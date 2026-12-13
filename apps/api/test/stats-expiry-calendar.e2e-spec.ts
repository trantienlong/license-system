import {
  type CustomerList,
  ERROR_MESSAGES,
  EXPIRY_MONTH_MESSAGE,
  type ExpiryCalendar,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Lịch hết hạn theo tháng (Story 6.4 TCCN 1): `GET /api/admin/stats/expiry-calendar` trên PostgreSQL
 * thật, e2e chạy với `TZ=UTC`. DB được làm sạch trước mỗi file, nên DB chỉ có khách của file này. Đồng
 * hồ đứng yên lúc 10:00 ngày 10/12/2026 giờ VN (lịch không phụ thuộc giờ hiện tại).
 */

const URL = '/api/admin/stats/expiry-calendar';
const NOW = new Date('2026-12-10T03:00:00.000Z');

/** 23:59:59 giờ VN của ngày `YYYY-MM-DD` (16:59:59Z cùng ngày). */
function endOfVnDay(date: string): Date {
  return new Date(`${date}T16:59:59.000Z`);
}

type Role = 'staffA' | 'staffB' | 'admin';

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): { field: string; message: string }[] {
  const error = (
    body as {
      error: {
        code: string;
        message: string;
        details: { fields: { field: string; message: string }[] };
      };
    }
  ).error;
  expect(error.code).toBe('VALIDATION_ERROR');
  expect(error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  return error.details.fields.map(({ field, message }) => ({ field, message }));
}

describe('GET /api/admin/stats/expiry-calendar (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/expiry-calendar?<query>` bằng `role`, phải 200. */
  const calendar = async (role: Role, query: string): Promise<ExpiryCalendar> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as ExpiryCalendar;
  };

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const a = actors.staffA.id;
    await Promise.all([
      // K1: 05/12; K2, K3 (bị khóa): 15/12.
      createCustomer(prisma, { ownerId: a, code: 'K1', expiresAt: endOfVnDay('2026-12-05') }),
      createCustomer(prisma, { ownerId: a, code: 'K2', expiresAt: endOfVnDay('2026-12-15') }),
      createCustomer(prisma, {
        ownerId: a,
        code: 'K3',
        expiresAt: endOfVnDay('2026-12-15'),
        locked: true,
        lockedReason: 'Thử',
        lockedAt: NOW,
      }),
      // K4: 23:59:59 VN ngày 31/12 (16:59:59Z), không rơi sang 01/01.
      createCustomer(prisma, { ownerId: a, code: 'K4', expiresAt: endOfVnDay('2026-12-31') }),
      // K5: 01/01/2027, thuộc tháng 1.
      createCustomer(prisma, { ownerId: a, code: 'K5', expiresAt: endOfVnDay('2027-01-01') }),
      // Đã xóa mềm, hết hạn 15/12: không bao giờ được tính.
      createCustomer(prisma, {
        ownerId: a,
        code: 'KX',
        expiresAt: endOfVnDay('2026-12-15'),
        deletedAt: NOW,
      }),
      // Chờ thanh toán (chưa có hạn): không có ngày nào.
      createCustomer(prisma, { ownerId: a, code: 'KP' }),
      // K6 của B: 15/12.
      createCustomer(prisma, {
        ownerId: actors.staffB.id,
        code: 'K6',
        expiresAt: endOfVnDay('2026-12-15'),
      }),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('counts each caller’s customers by VN day, locked included, deleted left out (TCCN 1)', async () => {
    const { staffB } = actors;

    expect(await calendar('staffA', 'month=2026-12')).toEqual({
      month: '2026-12',
      days: [
        { date: '2026-12-05', count: 1 },
        { date: '2026-12-15', count: 2 },
        { date: '2026-12-31', count: 1 },
      ],
    });
    expect(await calendar('staffB', 'month=2026-12')).toEqual({
      month: '2026-12',
      days: [{ date: '2026-12-15', count: 1 }],
    });
    expect(await calendar('admin', 'month=2026-12')).toEqual({
      month: '2026-12',
      days: [
        { date: '2026-12-05', count: 1 },
        { date: '2026-12-15', count: 3 },
        { date: '2026-12-31', count: 1 },
      ],
    });
    expect(await calendar('admin', `month=2026-12&staffId=${staffB.id}`)).toEqual(
      await calendar('staffB', 'month=2026-12'),
    );
  });

  it('gives STAFF their own numbers, even with staffId of someone else (TCCN 1)', async () => {
    const { staffA, staffB } = actors;
    expect(await calendar('staffB', `month=2026-12&staffId=${staffA.id}`)).toEqual({
      month: '2026-12',
      days: [{ date: '2026-12-15', count: 1 }],
    });
    expect(await calendar('staffA', `month=2026-12&staffId=${staffB.id}`)).toEqual(
      await calendar('staffA', 'month=2026-12'),
    );
  });

  it('keeps 23:59:59 VN of the last day in its month and 01/01 in January', async () => {
    expect(await calendar('staffA', 'month=2027-01')).toEqual({
      month: '2027-01',
      days: [{ date: '2027-01-01', count: 1 }],
    });
    expect(await calendar('staffB', 'month=2027-01')).toEqual({ month: '2027-01', days: [] });
  });

  it('answers a month without customers with no day', async () => {
    expect(await calendar('admin', 'month=2026-02')).toEqual({ month: '2026-02', days: [] });
    expect(await calendar('staffA', 'month=1000-01')).toEqual({ month: '1000-01', days: [] });
    expect(await calendar('staffA', 'month=9999-12')).toEqual({ month: '9999-12', days: [] });
  });

  it('gives each day the number of rows of the customer list for that day', async () => {
    for (const role of ['staffA', 'staffB', 'admin'] as const) {
      const { days } = await calendar(role, 'month=2026-12');
      for (const { date, count } of days) {
        const res = await clientOf(role)
          .get(`/api/admin/customers?expiresFrom=${date}&expiresTo=${date}`)
          .expect(200);
        expect((res.body as CustomerList).total).toBe(count);
      }
    }
  });

  it.each([
    ['month=2026-13', 'month=2026-13', 'month'],
    ['month=2026-1', 'month=2026-1', 'month'],
    ['month=0999-01', 'month=0999-01', 'month'],
    ['a missing month', 'staffId=7a2d0000-0000-4000-8000-000000000001', 'month'],
    ['staffId=abc', 'month=2026-12&staffId=abc', 'staffId'],
  ])('rejects %s with 400 VALIDATION_ERROR (TCCN 1)', async (_name, query, field) => {
    for (const role of ['staffA', 'admin'] as const) {
      const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
      expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
    }
  });

  it('says what a month looks like', async () => {
    const res = await clientOf('staffA').get(`${URL}?month=2026-13`).expect(400);
    expect(errorFields(res.body)).toEqual([{ field: 'month', message: EXPIRY_MONTH_MESSAGE }]);
  });

  it('writes no audit log', async () => {
    const before = await prisma.auditLog.count();
    await calendar('admin', 'month=2026-12');
    expect(await prisma.auditLog.count()).toBe(before);
  });

  it('answers 401 without a token', async () => {
    await request(app.getHttpServer())
      .get(`${URL}?month=2026-12`)
      .expect(401)
      .expect({
        error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
      });
  });
});
