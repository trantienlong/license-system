import {
  type CustomerList,
  type CustomerListItem,
  ERROR_MESSAGES,
  type ExpiringList,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { AdminUser } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Danh sách theo tab của Lịch hết hạn (Story 6.4 TCCN 2): `GET /api/admin/stats/expiring` trên
 * PostgreSQL thật, e2e chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 10:00 ngày 10/12/2026 giờ VN,
 * `warnDays` = 2. DB được làm sạch trước mỗi file, nên DB chỉ có khách của file này.
 */

const URL = '/api/admin/stats/expiring';
const CUSTOMERS_URL = '/api/admin/customers';
/** 10:00 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-10T03:00:00.000Z');

/** 23:59:59 giờ VN của ngày `YYYY-MM-DD` (16:59:59Z cùng ngày). */
function endOfVnDay(date: string): Date {
  return new Date(`${date}T16:59:59.000Z`);
}

type Role = 'staffA' | 'staffB' | 'admin';

/** Mọi khóa của một dòng danh sách khách (STAFF không có `createdBy`, `owner`). */
const STAFF_ROW_KEYS = [
  'id',
  'code',
  'username',
  'fullName',
  'phone',
  'email',
  'plan',
  'expiresAt',
  'daysLeft',
  'status',
  'isTrial',
  'maxDevices',
  'activeDevices',
  'lastLoginAt',
  'createdAt',
].sort();

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): string[] {
  const error = (
    body as { error: { code: string; message: string; details: { fields: { field: string }[] } } }
  ).error;
  expect(error.code).toBe('VALIDATION_ERROR');
  expect(error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  return error.details.fields.map(({ field }) => field);
}

function codes(list: ExpiringList): string[] {
  return list.items.map((item) => item.code);
}

describe('GET /api/admin/stats/expiring (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  /** Nhân viên C: một khách hết hạn đúng lúc NOW (chỉ ADMIN xem qua `staffId`). */
  let staffC: AdminUser;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/expiring?<query>` bằng `role`, phải 200. */
  const expiring = async (role: Role, query: string): Promise<ExpiringList> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as ExpiringList;
  };

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });
    staffC = await createAdminUser(prisma, { username: 'expiry.staff.c', fullName: 'Nhân viên C' });
    const a = actors.staffA.id;
    const customer = (code: string, input: Parameters<typeof createCustomer>[1]) =>
      createCustomer(prisma, { ...input, code });
    await Promise.all([
      // H1: hết hạn 23:59:59 hôm nay.
      customer('H1', { ownerId: a, expiresAt: endOfVnDay('2026-12-10') }),
      customer('H2', { ownerId: a, expiresAt: endOfVnDay('2026-12-12') }),
      // H3: khách dùng thử hết hạn 11/12 (vẫn tính vào sắp hết hạn).
      customer('H3', { ownerId: a, expiresAt: endOfVnDay('2026-12-11'), isTrial: true }),
      customer('H4', { ownerId: a, expiresAt: endOfVnDay('2026-12-15') }),
      customer('H5', { ownerId: a, expiresAt: endOfVnDay('2026-12-30') }),
      customer('H6', { ownerId: a, expiresAt: endOfVnDay('2027-01-24') }),
      // H7: hết hạn hôm qua; H8: 10/11/2026.
      customer('H7', { ownerId: a, expiresAt: endOfVnDay('2026-12-09') }),
      customer('H8', { ownerId: a, expiresAt: endOfVnDay('2026-11-10') }),
      // H9: bị khóa, hết hạn 11/12; H10: chờ thanh toán.
      customer('H9', {
        ownerId: a,
        expiresAt: endOfVnDay('2026-12-11'),
        locked: true,
        lockedReason: 'Thử',
        lockedAt: NOW,
      }),
      customer('H10', { ownerId: a }),
      // Đã xóa mềm, hết hạn hôm nay: không ở tab nào.
      customer('HX', { ownerId: a, expiresAt: endOfVnDay('2026-12-10'), deletedAt: NOW }),
      // Của B: hết hạn 11/12 (cùng lúc với H3, mã đứng trước).
      customer('B1', { ownerId: actors.staffB.id, expiresAt: endOfVnDay('2026-12-11') }),
      // Của C: hết hạn đúng lúc NOW.
      customer('C1', { ownerId: staffC.id, expiresAt: NOW }),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists the customers of A in each tab, in expiry order (TCCN 2)', async () => {
    expect(codes(await expiring('staffA', 'range=today'))).toEqual(['H1']);
    expect(codes(await expiring('staffA', 'range=warn'))).toEqual(['H1', 'H3', 'H2']);
    expect(codes(await expiring('staffA', 'range=7d'))).toEqual(['H1', 'H3', 'H2', 'H4']);
    expect(codes(await expiring('staffA', 'range=30d'))).toEqual(['H1', 'H3', 'H2', 'H4', 'H5']);
    expect(codes(await expiring('staffA', 'range=expired'))).toEqual(['H7', 'H8']);
  });

  it('leaves H6, the locked, the pending, the deleted and the customers of B out of every tab of A', async () => {
    const seen = new Set<string>();
    for (const range of ['today', 'warn', '7d', '30d', 'expired']) {
      codes(await expiring('staffA', `range=${range}`)).forEach((code) => seen.add(code));
    }
    for (const code of ['H6', 'H9', 'H10', 'HX', 'B1', 'C1']) {
      expect(seen.has(code)).toBe(false);
    }
  });

  it('has as many warn and expired rows as the quick filters of GET /customers (TCCN 2)', async () => {
    for (const role of ['staffA', 'staffB', 'admin'] as const) {
      const list = await clientOf(role).get(CUSTOMERS_URL).expect(200);
      const { counts } = list.body as CustomerList;
      expect((await expiring(role, 'range=warn')).total).toBe(counts.EXPIRING_SOON);
      expect((await expiring(role, 'range=expired')).total).toBe(counts.EXPIRED);
    }
    const list = await clientOf('staffA').get(CUSTOMERS_URL).expect(200);
    expect((list.body as CustomerList).counts).toMatchObject({ EXPIRING_SOON: 3, EXPIRED: 2 });
  });

  it('answers the paginated shape with rows of the customer list (owner only for ADMIN) (TCCN 2)', async () => {
    const list = await expiring('staffA', 'range=warn');
    expect(Object.keys(list).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(list).toMatchObject({ total: 3, page: 1, pageSize: 20 });
    const all = await clientOf('staffA').get(`${CUSTOMERS_URL}?pageSize=100`).expect(200);
    const byId = new Map(
      (all.body as CustomerList).items.map((item): [string, CustomerListItem] => [item.id, item]),
    );
    for (const item of list.items) {
      expect(Object.keys(item).sort()).toEqual(STAFF_ROW_KEYS);
      expect(item).toEqual(byId.get(item.id));
    }
    expect(list.items.map((item) => [item.status, item.daysLeft, item.isTrial])).toEqual([
      ['EXPIRING_SOON', 0, false],
      ['EXPIRING_SOON', 1, true],
      ['EXPIRING_SOON', 2, false],
    ]);

    const admin = await expiring('admin', 'range=warn');
    for (const item of admin.items) {
      expect(Object.keys(item).sort()).toEqual([...STAFF_ROW_KEYS, 'createdBy', 'owner'].sort());
    }
    expect(admin.items.find((item) => item.code === 'H1')?.owner).toEqual({
      id: actors.staffA.id,
      fullName: actors.staffA.fullName,
    });
  });

  it('gives ADMIN every customer, or those of staffId; same expiry sorted by code', async () => {
    const { staffA, staffB } = actors;
    expect(codes(await expiring('admin', 'range=warn'))).toEqual(['H1', 'B1', 'H3', 'H2']);
    expect(codes(await expiring('admin', `range=warn&staffId=${staffB.id}`))).toEqual(['B1']);
    expect(codes(await expiring('admin', `range=30d&staffId=${staffA.id}`))).toEqual([
      'H1',
      'H3',
      'H2',
      'H4',
      'H5',
    ]);
    expect(codes(await expiring('admin', 'range=expired'))).toEqual(['C1', 'H7', 'H8']);
  });

  it('gives STAFF their own customers, even with staffId of someone else', async () => {
    const { staffA, staffB } = actors;
    expect(await expiring('staffB', `range=warn&staffId=${staffA.id}`)).toEqual(
      await expiring('staffB', 'range=warn'),
    );
    expect(codes(await expiring('staffB', `range=30d&staffId=${staffA.id}`))).toEqual(['B1']);
    expect(codes(await expiring('staffA', `range=today&staffId=${staffB.id}`))).toEqual(['H1']);
  });

  it('puts a customer expiring exactly now in expired, not in today', async () => {
    expect(codes(await expiring('admin', `range=today&staffId=${staffC.id}`))).toEqual([]);
    expect(codes(await expiring('admin', `range=expired&staffId=${staffC.id}`))).toEqual(['C1']);
    const [row] = (await expiring('admin', `range=expired&staffId=${staffC.id}`)).items;
    expect(row).toMatchObject({ status: 'EXPIRED', daysLeft: 0 });
  });

  it('pages the tab in the same order', async () => {
    const page1 = await expiring('staffA', 'range=30d&pageSize=2');
    const page2 = await expiring('staffA', 'range=30d&pageSize=2&page=2');
    const page3 = await expiring('staffA', 'range=30d&pageSize=2&page=3');
    expect([codes(page1), codes(page2), codes(page3)]).toEqual([
      ['H1', 'H3'],
      ['H2', 'H4'],
      ['H5'],
    ]);
    expect(page2).toMatchObject({ total: 5, page: 2, pageSize: 2 });
  });

  it.each([
    ['range=abc', 'range=abc', 'range'],
    ['a missing range', '', 'range'],
    ['staffId=abc', 'range=warn&staffId=abc', 'staffId'],
    ['format=csv', 'range=warn&format=csv', 'format'],
    ['pageSize=101', 'range=warn&pageSize=101', 'pageSize'],
  ])('rejects %s with 400 VALIDATION_ERROR (TCCN 2)', async (_name, query, field) => {
    for (const role of ['staffA', 'admin'] as const) {
      const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
      expect(errorFields(res.body)).toEqual([field]);
    }
  });

  it('writes no audit log', async () => {
    const before = await prisma.auditLog.count();
    await expiring('admin', 'range=30d');
    expect(await prisma.auditLog.count()).toBe(before);
  });

  it('answers 401 without a token', async () => {
    await request(app.getHttpServer()).get(`${URL}?range=today`).expect(401);
  });
});
