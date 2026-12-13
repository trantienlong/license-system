import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AUDIT_DELETED_ACTOR_LABEL,
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  type ClientLoginResponse,
  ERROR_MESSAGES,
  type ErrorCode,
  type LicensePayloadV1,
  type LicenseCheckResponse,
  type PlanItem,
  TRASH_TYPES,
  TRASH_TYPE_MESSAGE,
  type TrashType,
  auditActorText,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  type AdminUser,
  AdminRole,
  type Customer,
  NotificationType,
  OrderStatus,
} from '../src/generated/prisma/client';
import { FILE_STORAGE, type FileStorage } from '../src/modules/files/file-storage';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  REFRESH_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createAnnouncement } from './support/announcements';
import {
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  openClientSession,
  randomFingerprint,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense } from './support/license-envelope';
import { rgbaPng } from './support/png-images';
import {
  createClientSession,
  createCustomer,
  createDevice,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, jsonBody, readXlsx } from './support/xlsx';

/*
 * Thùng rác (Story 7.1): danh sách theo loại và phạm vi (TCCN 1), khôi phục (TCCN 2, 3, 4, 5), xóa
 * vĩnh viễn (TCCN 6, 7), file Excel (TCCN 8). Các describe chạy theo thứ tự khai báo trên cùng một
 * DB: TCCN 1 và 8 đứng đầu (đếm đúng số bản ghi trong thùng rác), các phần sau chỉ kiểm theo id.
 */

const TRASH_URL = '/api/admin/trash';
/** 15/12/2026 12:00 giờ VN. Đồng hồ của app chỉ đi khi test gọi `clock.advance`. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const MINUTE = 60_000;
/** 31/12/2026 23:59:59 giờ VN. */
const EXPIRES_AT = new Date('2026-12-31T16:59:59.000Z');

type Role = 'staffA' | 'staffB' | 'admin';

function apiError(code: ErrorCode, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Bản sao của `item` không có các khóa `keys` (ví dụ `updatedAt`, đổi khi xóa mềm / khôi phục). */
function without(item: object, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)));
}

/** Mọi bảng của schema (model Prisma), để so số dòng trước và sau một lần xóa vĩnh viễn. */
const TABLES = [
  'adminUser',
  'refreshToken',
  'passwordResetToken',
  'customer',
  'plan',
  'order',
  'discountCode',
  'device',
  'trialDeviceUsage',
  'clientSession',
  'loginEvent',
  'usageDaily',
  'notification',
  'announcement',
  'appVersion',
  'setting',
  'auditLog',
  'counter',
] as const;
type Table = (typeof TABLES)[number];
type Counts = Record<Table, number>;

describe('/api/admin/trash (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let files: FileStorage;
  let actors: ScopeActors;
  let uploadDir: string;
  const originalUploadDir = process.env.UPLOAD_DIR;
  let ipCounter = 0;

  beforeAll(async () => {
    // Ảnh biên lai ghi dưới một `UPLOAD_DIR` tạm (ENV đọc khi dựng app).
    uploadDir = await mkdtemp(join(tmpdir(), 'license-trash-e2e-'));
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    files = app.get<FileStorage>(FILE_STORAGE);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
  });

  const as = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  const list = (role: Role, type: string, extra = '') =>
    as(role).get(`${TRASH_URL}?type=${type}${extra}`);
  const restore = (role: Role, type: string, id: string) =>
    as(role).post(`${TRASH_URL}/${type}/${id}/restore`);
  const purge = (role: Role, type: string, id: string) =>
    as(role).delete(`${TRASH_URL}/${type}/${id}`);

  const auditCount = () => prisma.auditLog.count();
  const auditRows = (action: AuditAction, entityId: string) =>
    prisma.auditLog.findMany({ where: { action, entityId }, orderBy: { id: 'asc' } });

  async function tableCounts(): Promise<Counts> {
    const counts = {} as Counts;
    for (const table of TABLES) {
      counts[table] = await (prisma[table] as unknown as { count: () => Promise<number> }).count();
    }
    return counts;
  }

  /** Số dòng đổi của từng bảng (chỉ bảng có đổi). */
  function changed(before: Counts, after: Counts): Partial<Counts> {
    const result: Partial<Counts> = {};
    for (const table of TABLES) {
      if (before[table] !== after[table]) {
        result[table] = after[table] - before[table];
      }
    }
    return result;
  }

  /** Đăng nhập web admin bằng mật khẩu, từ IP riêng. */
  const adminLogin = (username: string, password = TEST_PASSWORD) => {
    ipCounter += 1;
    return request(app.getHttpServer())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', `192.0.2.${(ipCounter % 250) + 1}`)
      .send({ username, password });
  };

  // ---------------------------------------------------------------------------------------------
  describe('listing by type and scope (TCCN 1) and the Excel file (TCCN 8)', () => {
    const T1 = new Date('2026-12-10T03:00:00.000Z');
    const T2 = new Date('2026-12-12T03:00:00.000Z');
    const T3 = new Date('2026-12-11T03:00:00.000Z');
    let customerA1: Customer;
    let customerA2: Customer;
    let customerB1: Customer;
    let staffDeleted: AdminUser;
    const ids: Record<Exclude<TrashType, 'customer' | 'staff'>, string> = {
      plan: '',
      discount: '',
      announcement: '',
    };

    beforeAll(async () => {
      [customerA1, customerA2, customerB1] = await Promise.all([
        createCustomer(prisma, {
          ownerId: actors.staffA.id,
          deletedAt: T1,
          fullName: 'Khách A xóa trước',
          expiresAt: EXPIRES_AT,
        }),
        createCustomer(prisma, {
          ownerId: actors.staffA.id,
          deletedAt: T2,
          fullName: 'Khách A xóa sau',
        }),
        createCustomer(prisma, { ownerId: actors.staffB.id, deletedAt: T3 }),
        createCustomer(prisma, { ownerId: actors.staffA.id }),
      ]);
      const [staff, , plan, , discount, , announcement] = await Promise.all([
        createAdminUser(prisma, {
          username: 'trash.list.deleted',
          fullName: 'Nhân viên đã xóa',
          deletedAt: T1,
        }),
        createAdminUser(prisma, { username: 'trash.list.live' }),
        createPlan(prisma, {
          name: 'Gói đã xóa',
          durationValue: 3,
          durationUnit: 'MONTH',
          price: 250_000,
          deletedAt: T1,
        }),
        createPlan(prisma, { name: 'Gói đang bán' }),
        createDiscountCode(prisma, {
          code: 'TRASHLIST',
          type: 'FIXED',
          value: 50_000,
          deletedAt: T1,
        }),
        createDiscountCode(prisma, { code: 'LIVELIST' }),
        createAnnouncement(prisma, {
          createdById: actors.admin.id,
          title: 'Thông báo đã xóa',
          target: 'ALL',
          endsAt: EXPIRES_AT,
          deletedAt: T1,
        }),
        createAnnouncement(prisma, { createdById: actors.staffA.id, target: 'OWNER' }),
      ]);
      staffDeleted = staff;
      ids.plan = plan.id;
      ids.discount = discount.id;
      ids.announcement = announcement.id;
    });

    it('gives staff A exactly their two deleted customers, latest deletion first, without owner', async () => {
      const res = await list('staffA', 'customer').expect(200);
      expect(res.body).toEqual({
        items: [
          {
            id: customerA2.id,
            deletedAt: T2.toISOString(),
            code: customerA2.code,
            fullName: 'Khách A xóa sau',
            username: customerA2.username,
            expiresAt: null,
          },
          {
            id: customerA1.id,
            deletedAt: T1.toISOString(),
            code: customerA1.code,
            fullName: 'Khách A xóa trước',
            username: customerA1.username,
            expiresAt: EXPIRES_AT.toISOString(),
          },
        ],
        total: 2,
        page: 1,
        pageSize: 20,
      });

      const second = await list('staffA', 'customer', '&page=2&pageSize=1').expect(200);
      expect(second.body).toMatchObject({ total: 2, page: 2, pageSize: 1 });
      expect((second.body as { items: { id: string }[] }).items.map((item) => item.id)).toEqual([
        customerA1.id,
      ]);
    });

    it('gives ADMIN three customers (with owner) and exactly one record of every other type', async () => {
      const customers = await list('admin', 'customer').expect(200);
      expect(customers.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      expect(customers.body.items).toEqual([
        expect.objectContaining({
          id: customerA2.id,
          owner: { id: actors.staffA.id, fullName: actors.staffA.fullName },
        }),
        expect.objectContaining({
          id: customerB1.id,
          owner: { id: actors.staffB.id, fullName: actors.staffB.fullName },
        }),
        expect.objectContaining({ id: customerA1.id }),
      ]);

      const staff = await list('admin', 'staff').expect(200);
      expect(staff.body).toEqual({
        items: [
          {
            id: staffDeleted.id,
            deletedAt: T1.toISOString(),
            fullName: 'Nhân viên đã xóa',
            username: 'trash.list.deleted',
            role: AdminRole.STAFF,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      const plans = await list('admin', 'plan').expect(200);
      expect(plans.body).toEqual({
        items: [
          {
            id: ids.plan,
            deletedAt: T1.toISOString(),
            name: 'Gói đã xóa',
            durationValue: 3,
            durationUnit: 'MONTH',
            price: 250_000,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      const discounts = await list('admin', 'discount').expect(200);
      expect(discounts.body).toEqual({
        items: [
          {
            id: ids.discount,
            deletedAt: T1.toISOString(),
            code: 'TRASHLIST',
            type: 'FIXED',
            value: 50_000,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      const announcements = await list('admin', 'announcement').expect(200);
      expect(announcements.body).toEqual({
        items: [
          {
            id: ids.announcement,
            deletedAt: T1.toISOString(),
            title: 'Thông báo đã xóa',
            target: 'ALL',
            planName: null,
            startsAt: '2026-12-01T00:00:00.000Z',
            endsAt: EXPIRES_AT.toISOString(),
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      });
    });

    it.each(TRASH_TYPES.filter((type) => type !== 'customer'))(
      'answers 403 to a staff asking for type=%s',
      async (type) => {
        await list('staffA', type).expect(403).expect(apiError('FORBIDDEN'));
        await list('staffB', type).expect(403).expect(apiError('FORBIDDEN'));
      },
    );

    it.each(['', '?type=', '?type=customers', '?type=CUSTOMER', '?type=order'])(
      'answers 400 VALIDATION_ERROR for a missing or wrong type (%s)',
      async (query) => {
        await as('admin')
          .get(`${TRASH_URL}${query}`)
          .expect(400)
          .expect(
            apiError('VALIDATION_ERROR', {
              fields: [{ field: 'type', message: TRASH_TYPE_MESSAGE }],
            }),
          );
      },
    );

    it('answers 400 for a wrong :type in the path and 401 without a session', async () => {
      await restore('admin', 'orders', customerA1.id)
        .expect(400)
        .expect(
          apiError('VALIDATION_ERROR', {
            fields: [{ field: 'type', message: TRASH_TYPE_MESSAGE }],
          }),
        );
      await purge('admin', 'Customer', customerA1.id).expect(400);
      const server = app.getHttpServer();
      await request(server).get(`${TRASH_URL}?type=customer`).expect(401);
      await request(server).post(`${TRASH_URL}/customer/${customerA1.id}/restore`).expect(401);
      await request(server).delete(`${TRASH_URL}/customer/${customerA1.id}`).expect(401);
    });

    const download = (role: Role, type: string) =>
      asBuffer(as(role).get(`${TRASH_URL}?type=${type}&format=xlsx`));

    it('exports the same rows in the same order as the JSON list (TCCN 8)', async () => {
      const cases: [Role, TrashType][] = [
        ['staffA', 'customer'],
        ['staffB', 'customer'],
        ...TRASH_TYPES.map((type): [Role, TrashType] => ['admin', type]),
      ];
      for (const [role, type] of cases) {
        const json = await list(role, type).expect(200);
        const res = await download(role, type).expect(200);
        expect(res.headers['content-type']).toBe(XLSX_TYPE);
        expect(res.headers['content-disposition']).toBe(
          'attachment; filename="thung-rac_2026-12-15.xlsx"',
        );
        const sheet = await readXlsx(res.body);
        expect(sheet.name).toBe('Thùng rác');
        expect(sheet.headers.at(-1)).toBe('Ngày xóa');
        const items = (json.body as { items: Record<string, unknown>[] }).items;
        expect(sheet.rows).toHaveLength(items.length);
        // Cột đầu là mã / tên / tiêu đề của từng loại, cùng thứ tự với JSON.
        const firstKey = {
          customer: 'code',
          staff: 'fullName',
          plan: 'name',
          discount: 'code',
          announcement: 'title',
        }[type];
        expect(sheet.rows.map((row) => row[0])).toEqual(items.map((item) => item[firstKey]));
      }
    });

    it('gives the customer file of staff no owner column, and ADMIN one (TCCN 8)', async () => {
      const staffFile = await readXlsx((await download('staffA', 'customer').expect(200)).body);
      expect(staffFile.headers).toEqual(['Mã', 'Họ tên', 'Username', 'Hết hạn', 'Ngày xóa']);
      const adminFile = await readXlsx((await download('admin', 'customer').expect(200)).body);
      expect(adminFile.headers).toEqual([
        'Mã',
        'Họ tên',
        'Username',
        'Hết hạn',
        'Người phụ trách',
        'Ngày xóa',
      ]);
      expect(adminFile.rows.map((row) => row[4])).toEqual([
        actors.staffA.fullName,
        actors.staffB.fullName,
        actors.staffA.fullName,
      ]);
      // Ngày giờ ghi theo giờ VN (exceljs đọc ô ngày thành Date mang giờ VN ở UTC).
      expect(adminFile.rows[2]![3]).toEqual(new Date('2026-12-31T23:59:59.000Z'));
      expect(adminFile.rows[2]![5]).toEqual(new Date('2026-12-10T10:00:00.000Z'));
    });

    it('answers 403 JSON to a staff exporting another type (TCCN 8)', async () => {
      const res = await download('staffA', 'staff').expect(403);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(jsonBody(res)).toEqual(apiError('FORBIDDEN'));
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('restoring a customer as it was (TCCN 2)', () => {
    it('brings back expiry, devices, lock, plan and owner, ends the old session, and audits once', async () => {
      const plan = await createPlan(prisma, { name: 'Gói của K' });
      const k = await createLoginCustomer(prisma, {
        ownerId: actors.staffA.id,
        expiresAt: EXPIRES_AT,
        firstActivatedAt: NOW,
        maxDevices: 2,
        currentPlanId: plan.id,
      });
      const fp1 = randomFingerprint();
      const fp2 = randomFingerprint();
      await clientLogin(app, { username: k.username, fingerprint: fp1 }).expect(200);
      const second = await clientLogin(app, { username: k.username, fingerprint: fp2 }).expect(200);
      const token = (second.body as ClientLoginResponse).sessionToken;
      expect(await prisma.clientSession.count({ where: { customerId: k.id, endedAt: null } })).toBe(
        1,
      );

      const detailBefore = await as('staffA').get(`/api/admin/customers/${k.id}`).expect(200);
      const adminDetailBefore = await as('admin').get(`/api/admin/customers/${k.id}`).expect(200);
      const devicesBefore = await as('staffA')
        .get(`/api/admin/customers/${k.id}/devices`)
        .expect(200);
      clock.advance(MINUTE);
      await as('staffA').delete(`/api/admin/customers/${k.id}`).expect(204);
      const auditBefore = await auditCount();
      clock.advance(MINUTE);

      await restore('staffA', 'customer', k.id).expect(204);
      // Đúng một dòng nhật ký cho lần khôi phục.
      expect(await auditCount()).toBe(auditBefore + 1);

      const listAfter = await as('staffA').get('/api/admin/customers?pageSize=100').expect(200);
      expect(
        (listAfter.body as { items: { id: string }[] }).items.map((item) => item.id),
      ).toContain(k.id);
      await as('staffA')
        .get(`/api/admin/customers/${k.id}`)
        .expect(200)
        .expect((res) => expect(res.body).toEqual(detailBefore.body));
      await as('admin')
        .get(`/api/admin/customers/${k.id}`)
        .expect(200)
        .expect((res) => expect(res.body).toEqual(adminDetailBefore.body));
      await as('staffA')
        .get(`/api/admin/customers/${k.id}/devices`)
        .expect(200)
        .expect((res) => expect(res.body).toEqual(devicesBefore.body));
      const trash = await list('staffA', 'customer', '&pageSize=100').expect(200);
      expect(
        (trash.body as { items: { id: string }[] }).items.map((item) => item.id),
      ).not.toContain(k.id);

      const sessions = await prisma.clientSession.findMany({ where: { customerId: k.id } });
      expect(sessions.every((session) => session.endedAt !== null)).toBe(true);
      const restoredEnded = sessions.filter((session) => session.endReason === 'ACCOUNT_DELETED');
      expect(restoredEnded).toHaveLength(1);
      expect(restoredEnded[0]!.endedAt).toEqual(clock.now());

      const check = await clientLicenseCall(app, 'check', { token, fingerprint: fp2 }).expect(401);
      expect((check.body as { error: { code: string } }).error.code).toBe('SESSION_REVOKED');

      // Máy cũ đăng nhập lại không chiếm thêm suất (2 / 2 máy); máy thứ ba thì bị từ chối.
      await clientLogin(app, { username: k.username, fingerprint: fp1 }).expect(200);
      expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(2);
      const third = await clientLogin(app, {
        username: k.username,
        fingerprint: randomFingerprint(),
      });
      expect(third.status).toBe(403);
      expect((third.body as { error: { code: string } }).error.code).toBe('DEVICE_LIMIT');

      const logs = await auditRows(AuditAction.CUSTOMER_RESTORE, k.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        actorId: actors.staffA.id,
        entityType: AuditEntityType.CUSTOMER,
        customerId: k.id,
        after: { deletedAt: null, endedSessions: 1 },
      });
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('restoring outside scope or outside the trash (TCCN 3)', () => {
    it('answers 404 / 403 and changes nothing', async () => {
      const k = await createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: NOW });
      const c = await createCustomer(prisma, { ownerId: actors.staffA.id });
      const staff = await createAdminUser(prisma, { username: 'trash.tccn3', deletedAt: NOW });
      const before = await tableCounts();
      const rows = async () =>
        Promise.all([
          prisma.customer.findMany({ where: { id: { in: [k.id, c.id] } }, orderBy: { id: 'asc' } }),
          prisma.adminUser.findUniqueOrThrow({ where: { id: staff.id } }),
        ]);
      const snapshot = await rows();

      await restore('staffB', 'customer', k.id).expect(404).expect(apiError('NOT_FOUND'));
      await restore('staffA', 'customer', c.id).expect(404).expect(apiError('NOT_FOUND'));
      await restore('staffA', 'customer', '7a2d0000-0000-4000-8000-00000000dead')
        .expect(404)
        .expect(apiError('NOT_FOUND'));
      await restore('staffA', 'customer', 'not-a-uuid').expect(404).expect(apiError('NOT_FOUND'));
      await restore('staffA', 'staff', staff.id).expect(403).expect(apiError('FORBIDDEN'));

      expect(await rows()).toEqual(snapshot);
      expect(await tableCounts()).toEqual(before);
    });

    it('lets staff B neither restore nor purge any deleted record of staff A or ADMIN, in every type', async () => {
      const [
        customerOfA,
        customerOfAdmin,
        staff,
        plan,
        discount,
        announcementOfA,
        announcementOfAdmin,
      ] = await Promise.all([
        createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: NOW }),
        createCustomer(prisma, { ownerId: actors.admin.id, deletedAt: NOW }),
        createAdminUser(prisma, { username: 'trash.extra.staff', deletedAt: NOW }),
        createPlan(prisma, { deletedAt: NOW }),
        createDiscountCode(prisma, { code: 'TRASHEXTRA', deletedAt: NOW }),
        createAnnouncement(prisma, {
          createdById: actors.staffA.id,
          target: 'OWNER',
          deletedAt: NOW,
        }),
        createAnnouncement(prisma, { createdById: actors.admin.id, deletedAt: NOW }),
      ]);
      const targets: [TrashType, string, number][] = [
        ['customer', customerOfA.id, 404],
        ['customer', customerOfAdmin.id, 404],
        ['staff', staff.id, 403],
        ['plan', plan.id, 403],
        ['discount', discount.id, 403],
        ['announcement', announcementOfA.id, 403],
        ['announcement', announcementOfAdmin.id, 403],
      ];
      const before = await tableCounts();
      for (const [type, id, restoreStatus] of targets) {
        await restore('staffB', type, id)
          .expect(restoreStatus)
          .expect(apiError(restoreStatus === 404 ? 'NOT_FOUND' : 'FORBIDDEN'));
        await purge('staffB', type, id).expect(403).expect(apiError('FORBIDDEN'));
        // Nhân viên A cũng không xóa vĩnh viễn được (kể cả khách và thông báo của chính mình).
        await purge('staffA', type, id).expect(403).expect(apiError('FORBIDDEN'));
      }
      expect(await tableCounts()).toEqual(before);
      const stillDeleted = await Promise.all([
        prisma.customer.count({
          where: { id: { in: [customerOfA.id, customerOfAdmin.id] }, deletedAt: { not: null } },
        }),
        prisma.adminUser.count({ where: { id: staff.id, deletedAt: { not: null } } }),
        prisma.plan.count({ where: { id: plan.id, deletedAt: { not: null } } }),
        prisma.discountCode.count({ where: { id: discount.id, deletedAt: { not: null } } }),
        prisma.announcement.count({
          where: {
            id: { in: [announcementOfA.id, announcementOfAdmin.id] },
            deletedAt: { not: null },
          },
        }),
      ]);
      expect(stillDeleted).toEqual([2, 1, 1, 1, 2]);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('username or code taken when restoring (TCCN 4)', () => {
    it('answers 409 and keeps the old record in the trash', async () => {
      const oldCustomer = await createCustomer(prisma, {
        ownerId: actors.staffA.id,
        username: 'an01',
        deletedAt: NOW,
      });
      await createCustomer(prisma, { ownerId: actors.staffB.id, username: 'an01' });
      const oldStaff = await createAdminUser(prisma, { username: 'nv01', deletedAt: NOW });
      await createAdminUser(prisma, { username: 'nv01' });
      const oldCode = await createDiscountCode(prisma, { code: 'TET2027', deletedAt: NOW });
      await createDiscountCode(prisma, { code: 'TET2027' });
      const auditBefore = await auditCount();

      await restore('staffA', 'customer', oldCustomer.id)
        .expect(409)
        .expect(apiError('USERNAME_TAKEN'));
      await restore('admin', 'customer', oldCustomer.id)
        .expect(409)
        .expect(apiError('USERNAME_TAKEN'));
      await restore('admin', 'staff', oldStaff.id).expect(409).expect(apiError('USERNAME_TAKEN'));
      await restore('admin', 'discount', oldCode.id)
        .expect(409)
        .expect(apiError('DISCOUNT_CODE_TAKEN'));

      expect(ERROR_MESSAGES.USERNAME_TAKEN).toBe('Tên đăng nhập đã được dùng.');
      expect(ERROR_MESSAGES.DISCOUNT_CODE_TAKEN).toBe('Mã giảm giá đã tồn tại.');
      await expect(
        Promise.all([
          prisma.customer.findUniqueOrThrow({ where: { id: oldCustomer.id } }),
          prisma.adminUser.findUniqueOrThrow({ where: { id: oldStaff.id } }),
          prisma.discountCode.findUniqueOrThrow({ where: { id: oldCode.id } }),
        ]),
      ).resolves.toEqual([
        expect.objectContaining({ deletedAt: NOW }),
        expect.objectContaining({ deletedAt: NOW }),
        expect.objectContaining({ deletedAt: NOW }),
      ]);
      expect(await auditCount()).toBe(auditBefore);
    });

    it.each([1, 2, 3])(
      'lets exactly one of a concurrent restore and create win, the other getting 409, never 500 (round %i)',
      async (round) => {
        const username = `song.song.${round}`;
        const code = `SONGSONG${round}`;
        const [customer, staff, discount] = await Promise.all([
          createCustomer(prisma, { ownerId: actors.staffA.id, username, deletedAt: NOW }),
          createAdminUser(prisma, { username, deletedAt: NOW }),
          createDiscountCode(prisma, { code, deletedAt: NOW }),
        ]);
        const [
          customerRestore,
          customerCreate,
          staffRestore,
          staffCreate,
          codeRestore,
          codeCreate,
        ] = await Promise.all([
          restore('staffA', 'customer', customer.id),
          as('staffA')
            .post('/api/admin/customers')
            .send({ fullName: 'Khách song song', username, password: 'Mat-khau-khach-1' }),
          restore('admin', 'staff', staff.id),
          as('admin')
            .post('/api/admin/staff')
            .send({ fullName: 'Nhân viên song song', username, password: 'Mat-khau-tam-1' }),
          restore('admin', 'discount', discount.id),
          as('admin').post('/api/admin/discount-codes').send({ code, type: 'PERCENT', value: 10 }),
        ]);
        const pairs: [request.Response, request.Response, number, ErrorCode][] = [
          [customerRestore, customerCreate, 201, 'USERNAME_TAKEN'],
          [staffRestore, staffCreate, 201, 'USERNAME_TAKEN'],
          [codeRestore, codeCreate, 201, 'DISCOUNT_CODE_TAKEN'],
        ];
        for (const [restored, created, createdStatus, code409] of pairs) {
          const statuses = [restored.status, created.status];
          expect(statuses).not.toContain(500);
          if (restored.status === 204) {
            expect({ status: created.status, body: created.body as unknown }).toEqual({
              status: 409,
              body: apiError(code409),
            });
          } else {
            expect({ status: restored.status, body: restored.body as unknown }).toEqual({
              status: 409,
              body: apiError(code409),
            });
            expect(created.status).toBe(createdStatus);
          }
        }
        // Đúng một bản ghi chưa xóa mỗi loại.
        expect(await prisma.customer.count({ where: { username, deletedAt: null } })).toBe(1);
        expect(await prisma.adminUser.count({ where: { username, deletedAt: null } })).toBe(1);
        expect(await prisma.discountCode.count({ where: { code, deletedAt: null } })).toBe(1);
      },
    );
  });

  // ---------------------------------------------------------------------------------------------
  describe('restoring staff, plan, discount code and announcement (TCCN 5)', () => {
    it('lets a restored staff log in with the old password, never with the old refresh token', async () => {
      const staff = await createAdminUser(prisma, {
        username: 'trash.restore.staff',
        fullName: 'Nhân viên khôi phục',
      });
      const session = await adminLogin(staff.username).expect(200);
      const oldRefresh = refreshTokenFrom(session);
      const before = await as('admin').get(`/api/admin/staff/${staff.id}`).expect(200);
      clock.advance(MINUTE);
      await as('admin').delete(`/api/admin/staff/${staff.id}`).expect(204);
      await adminLogin(staff.username).expect(403).expect(apiError('ACCOUNT_DISABLED'));

      await restore('admin', 'staff', staff.id).expect(204);

      const listed = await as('admin').get('/api/admin/staff?pageSize=100').expect(200);
      expect((listed.body as { items: unknown[] }).items).toContainEqual(before.body);
      await adminLogin(staff.username).expect(200);
      await request(app.getHttpServer())
        .post(REFRESH_URL)
        .set('Cookie', refreshCookieHeader(oldRefresh))
        .expect(401);
      expect(await auditRows(AuditAction.STAFF_RESTORE, staff.id)).toEqual([
        expect.objectContaining({
          actorId: actors.admin.id,
          entityType: AuditEntityType.ADMIN_USER,
          after: { deletedAt: null },
        }),
      ]);
    });

    it('puts a restored default plan last and keeps at most one default plan', async () => {
      const plans = async () =>
        (await as('admin').get('/api/admin/plans').expect(200)).body as PlanItem[];
      const created = await as('admin')
        .post('/api/admin/plans')
        .send({
          name: 'Gói mặc định khôi phục',
          durationValue: 1,
          durationUnit: 'YEAR',
          price: 900_000,
          isDefaultRenewal: true,
        })
        .expect(201);
      const plan = created.body as PlanItem;
      clock.advance(MINUTE);
      await as('admin').delete(`/api/admin/plans/${plan.id}`).expect(204);
      await as('admin')
        .post('/api/admin/plans')
        .send({ name: 'Gói tạo sau', durationValue: 1, durationUnit: 'MONTH', price: 1000 })
        .expect(201);

      await restore('admin', 'plan', plan.id).expect(204);

      const after = await plans();
      const restored = after.at(-1)!;
      expect(without(restored, 'updatedAt', 'sortOrder')).toEqual(
        without(plan, 'updatedAt', 'sortOrder'),
      );
      expect(restored.id).toBe(plan.id);
      expect(after.slice(0, -1).every((item) => item.sortOrder < restored.sortOrder)).toBe(true);
      expect(await prisma.plan.count({ where: { isDefaultRenewal: true } })).toBe(1);
      expect(restored.isDefaultRenewal).toBe(true);
      expect(await auditRows(AuditAction.PLAN_RESTORE, plan.id)).toHaveLength(1);
      // Sắp xếp lại vẫn dùng được với tập gói mới (gói khôi phục đã có trong danh sách).
      await as('admin')
        .post('/api/admin/plans/reorder')
        .send({ ids: after.map((item) => item.id) })
        .expect(200);
    });

    it('restores a discount code as it was', async () => {
      const created = await as('admin')
        .post('/api/admin/discount-codes')
        .send({ code: 'KHOIPHUC', type: 'FIXED', value: 20_000, maxUses: 5 })
        .expect(201);
      await prisma.discountCode.update({ where: { id: created.body.id }, data: { usedCount: 2 } });
      const before = (await as('admin').get('/api/admin/discount-codes').expect(200)).body as {
        id: string;
      }[];
      const item = before.find((row) => row.id === created.body.id)!;
      clock.advance(MINUTE);
      await as('admin').delete(`/api/admin/discount-codes/${item.id}`).expect(204);

      await restore('admin', 'discount', item.id).expect(204);

      const after = (await as('admin').get('/api/admin/discount-codes').expect(200)).body as {
        id: string;
      }[];
      expect(
        without(
          after.find((row) => row.id === item.id)!,
          'updatedAt',
        ),
      ).toEqual(without(item, 'updatedAt'));
      expect(await auditRows(AuditAction.DISCOUNT_CODE_RESTORE, item.id)).toHaveLength(1);
    });

    it('brings a restored announcement back into the check of the customers it targets', async () => {
      const customer = await createLoginCustomer(prisma, {
        ownerId: actors.staffA.id,
        expiresAt: EXPIRES_AT,
        firstActivatedAt: NOW,
      });
      const opened = await openClientSession(prisma, { customerId: customer.id });
      const announcementsInCheck = async () => {
        const res = await clientLicenseCall(app, 'check', {
          token: opened.token,
          fingerprint: opened.fingerprint,
        }).expect(200);
        const payload = decodeLicense<LicensePayloadV1>(
          (res.body as LicenseCheckResponse).envelope,
        );
        return payload.announcements.map((item) => item.id);
      };
      const created = await as('staffA')
        .post('/api/admin/announcements')
        .send({ title: 'Bảo trì', content: 'Tối nay bảo trì', level: 'INFO', target: 'OWNER' })
        .expect(201);
      const id = created.body.id as string;
      const before = await as('admin').get(`/api/admin/announcements/${id}`).expect(200);
      expect(await announcementsInCheck()).toContain(id);
      clock.advance(MINUTE);
      await as('staffA').delete(`/api/admin/announcements/${id}`).expect(204);
      expect(await announcementsInCheck()).not.toContain(id);

      await restore('admin', 'announcement', id).expect(204);

      expect(await announcementsInCheck()).toContain(id);
      const after = await as('admin').get(`/api/admin/announcements/${id}`).expect(200);
      expect(without(after.body as object, 'updatedAt')).toEqual(
        without(before.body as object, 'updatedAt'),
      );
      expect(await auditRows(AuditAction.ANNOUNCEMENT_RESTORE, id)).toEqual([
        expect.objectContaining({ actorId: actors.admin.id, after: { deletedAt: null } }),
      ]);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('purging a customer (TCCN 6)', () => {
    /** Khách có 2 đơn (1 hoàn tất có ảnh biên lai, 1 đã hủy), 2 máy, 3 phiên, 5 lượt đăng nhập, 4 ngày sử dụng, 2 thông báo web. */
    async function customerWithData(
      label: string,
    ): Promise<{ customer: Customer; imageKey: string }> {
      const customer = await createCustomer(prisma, {
        ownerId: actors.staffA.id,
        expiresAt: EXPIRES_AT,
      });
      const imageKey = `receipts/trash-${label}.png`;
      await files.put(imageKey, rgbaPng());
      const completed = await createOrder(prisma, {
        customerId: customer.id,
        createdById: actors.staffA.id,
        status: OrderStatus.COMPLETED,
        paidAt: NOW,
        receiptImageKey: imageKey,
      });
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: actors.staffA.id,
        status: OrderStatus.CANCELLED,
      });
      const devices = await Promise.all(
        [1, 2].map(() => createDevice(prisma, { customerId: customer.id })),
      );
      await Promise.all(
        [0, 0, 1].map((index) =>
          createClientSession(prisma, { customerId: customer.id, deviceId: devices[index]!.id }),
        ),
      );
      await prisma.loginEvent.createMany({
        data: Array.from({ length: 5 }, () => ({
          customerId: customer.id,
          usernameAttempted: customer.username,
          result: 'SUCCESS' as const,
        })),
      });
      await prisma.usageDaily.createMany({
        data: [1, 2, 3, 4].map((day) => ({
          customerId: customer.id,
          date: new Date(`2026-12-0${day}T00:00:00.000Z`),
          minutes: 30,
          sessions: 1,
        })),
      });
      await prisma.notification.createMany({
        data: [
          {
            recipientId: actors.staffA.id,
            type: NotificationType.EXPIRING_SOON,
            customerId: customer.id,
            title: 'Sắp hết hạn',
            body: customer.code,
            dedupeKey: `trash:${label}:customer`,
          },
          {
            recipientId: actors.admin.id,
            type: NotificationType.ORDER_COMPLETED_BY_STAFF,
            orderId: completed.id,
            title: 'Nhân viên xác nhận đã thu',
            body: customer.code,
            dedupeKey: `trash:${label}:order`,
          },
        ],
      });
      return { customer, imageKey };
    }

    it('deletes the customer and its rows in one transaction, keeps the audit log, other customers untouched', async () => {
      const k = await customerWithData('k');
      const other = await customerWithData('other');
      await as('staffA').delete(`/api/admin/customers/${k.customer.id}`).expect(204);
      const kAuditBefore = await prisma.auditLog.findMany({
        where: { customerId: k.customer.id },
        orderBy: { id: 'asc' },
      });
      expect(kAuditBefore.map((row) => row.action)).toEqual([AuditAction.CUSTOMER_DELETE]);

      // STAFF không xóa vĩnh viễn được; khách chưa xóa mềm: 404.
      await purge('staffA', 'customer', k.customer.id).expect(403).expect(apiError('FORBIDDEN'));
      await purge('admin', 'customer', other.customer.id).expect(404).expect(apiError('NOT_FOUND'));

      // Một bước xóa lỗi (giả lập bằng trigger): 500, không dòng nào bị xóa, ảnh còn nguyên.
      const before = await tableCounts();
      // DDL cố định, không có tham số: tagged template như `test/setup/reset-db.ts`.
      await prisma.$executeRaw`
        CREATE FUNCTION trash_e2e_fail() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'simulated failure';
        END
        $$`;
      await prisma.$executeRaw`
        CREATE TRIGGER trash_e2e_fail BEFORE DELETE ON "UsageDaily"
        FOR EACH ROW EXECUTE FUNCTION trash_e2e_fail()`;
      try {
        await purge('admin', 'customer', k.customer.id)
          .expect(500)
          .expect(apiError('INTERNAL_ERROR'));
      } finally {
        await prisma.$executeRaw`DROP TRIGGER IF EXISTS trash_e2e_fail ON "UsageDaily"`;
        await prisma.$executeRaw`DROP FUNCTION IF EXISTS trash_e2e_fail()`;
      }
      expect(await tableCounts()).toEqual(before);
      expect(await files.get(k.imageKey)).not.toBeNull();

      await purge('admin', 'customer', k.customer.id).expect(204);

      const after = await tableCounts();
      expect(changed(before, after)).toEqual({
        customer: -1,
        order: -2,
        device: -2,
        clientSession: -3,
        loginEvent: -5,
        usageDaily: -4,
        notification: -2,
        auditLog: 1,
      });
      const id = k.customer.id;
      await expect(
        Promise.all([
          prisma.customer.count({ where: { id } }),
          prisma.order.count({ where: { customerId: id } }),
          prisma.device.count({ where: { customerId: id } }),
          prisma.clientSession.count({ where: { customerId: id } }),
          prisma.loginEvent.count({ where: { customerId: id } }),
          prisma.usageDaily.count({ where: { customerId: id } }),
          prisma.notification.count({ where: { body: k.customer.code } }),
        ]),
      ).resolves.toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(await files.get(k.imageKey)).toBeNull();
      // Khách khác giữ nguyên dữ liệu và ảnh.
      expect(await files.get(other.imageKey)).not.toBeNull();
      await expect(
        Promise.all([
          prisma.order.count({ where: { customerId: other.customer.id } }),
          prisma.device.count({ where: { customerId: other.customer.id } }),
          prisma.clientSession.count({ where: { customerId: other.customer.id } }),
          prisma.loginEvent.count({ where: { customerId: other.customer.id } }),
          prisma.usageDaily.count({ where: { customerId: other.customer.id } }),
          prisma.notification.count({ where: { body: other.customer.code } }),
        ]),
      ).resolves.toEqual([2, 2, 3, 5, 4, 2]);

      const kAuditAfter = await prisma.auditLog.findMany({
        where: { customerId: id },
        orderBy: { id: 'asc' },
      });
      expect(kAuditAfter.slice(0, kAuditBefore.length)).toEqual(kAuditBefore);
      expect(kAuditAfter.map((row) => row.action)).toEqual([
        AuditAction.CUSTOMER_DELETE,
        AuditAction.CUSTOMER_PURGE,
      ]);
      expect(kAuditAfter[1]).toMatchObject({
        actorId: actors.admin.id,
        entityType: AuditEntityType.CUSTOMER,
        entityId: id,
        before: {
          code: k.customer.code,
          fullName: k.customer.fullName,
          username: k.customer.username,
          deleted: {
            notifications: 2,
            clientSessions: 3,
            devices: 2,
            orders: 2,
            loginEvents: 5,
            usageDaily: 4,
          },
        },
        after: null,
      });
      expect(JSON.stringify(kAuditAfter[1]!.before)).not.toContain('passwordHash');
      // Đã xóa hẳn: không còn trong thùng rác, thao tác lại là 404.
      await purge('admin', 'customer', id).expect(404);
      await restore('admin', 'customer', id).expect(404);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('purging staff, plan, discount code and announcement (TCCN 7)', () => {
    it('purges an unreferenced staff with tokens, reset links and notifications; the audit log shows "Tài khoản đã xóa"', async () => {
      const x = await createAdminUser(prisma, {
        username: 'trash.purge.x',
        fullName: 'Nhân viên X',
      });
      const createdByX = await createAdminUser(prisma, { username: 'trash.created.by.x' });
      await prisma.adminUser.update({ where: { id: createdByX.id }, data: { createdById: x.id } });
      await adminLogin(x.username).expect(200);
      await prisma.passwordResetToken.create({
        data: { adminUserId: x.id, tokenHash: 'trash-e2e-reset-x', expiresAt: EXPIRES_AT },
      });
      await prisma.notification.create({
        data: {
          recipientId: x.id,
          type: NotificationType.SYSTEM,
          title: 'Thông báo của X',
          body: 'X',
          dedupeKey: 'trash:x',
        },
      });
      const oldLog = await prisma.auditLog.create({
        data: {
          actorId: x.id,
          actorRole: AdminRole.STAFF,
          action: AuditAction.PASSWORD_CHANGE,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: x.id,
        },
      });
      await as('admin').delete(`/api/admin/staff/${x.id}`).expect(204);
      const before = await tableCounts();

      await purge('admin', 'staff', x.id).expect(204);

      expect(changed(before, await tableCounts())).toEqual({
        adminUser: -1,
        refreshToken: -1,
        passwordResetToken: -1,
        notification: -1,
        auditLog: 1,
      });
      expect(await prisma.adminUser.findUnique({ where: { id: x.id } })).toBeNull();
      expect(
        (await prisma.adminUser.findUniqueOrThrow({ where: { id: createdByX.id } })).createdById,
      ).toBeNull();
      const logs = await as('admin').get(`/api/admin/audit-logs?actorId=${x.id}`).expect(200);
      const items = (logs.body as { items: AuditLogItem[] }).items;
      expect(items.map((item) => item.id)).toContain(String(oldLog.id));
      for (const item of items) {
        expect(item).toMatchObject({ actorId: x.id, actor: null });
        expect(auditActorText(item)).toBe(AUDIT_DELETED_ACTOR_LABEL);
      }
      const purgeLogs = await auditRows(AuditAction.STAFF_PURGE, x.id);
      expect(purgeLogs).toEqual([
        expect.objectContaining({
          actorId: actors.admin.id,
          entityType: AuditEntityType.ADMIN_USER,
          before: {
            username: 'trash.purge.x',
            fullName: 'Nhân viên X',
            role: AdminRole.STAFF,
            clearedCreatedBy: 1,
            deleted: { refreshTokens: 1, passwordResetTokens: 1, notifications: 1 },
          },
        }),
      ]);
      expect(JSON.stringify(purgeLogs[0]!.before)).not.toMatch(
        /passwordHash|tokenHash|trash-e2e-reset-x/,
      );
    });

    it('refuses a staff still referenced with 409 STAFF_IN_USE naming the references', async () => {
      const make = (username: string) => createAdminUser(prisma, { username, deletedAt: NOW });
      const [creator, credited, announcer, all] = await Promise.all([
        make('trash.y.customer'),
        make('trash.y.order'),
        make('trash.y.announcement'),
        make('trash.y.all'),
      ]);
      // Người tạo khách đã ở thùng rác (người phụ trách là admin).
      await createCustomer(prisma, {
        ownerId: actors.admin.id,
        createdById: creator.id,
        deletedAt: NOW,
      });
      const adminCustomer = await createCustomer(prisma, { ownerId: actors.admin.id });
      await createOrder(prisma, {
        customerId: adminCustomer.id,
        createdById: actors.admin.id,
        creditedToId: credited.id,
      });
      await createAnnouncement(prisma, {
        createdById: announcer.id,
        target: 'OWNER',
        deletedAt: NOW,
      });
      await createCustomer(prisma, { ownerId: all.id, deletedAt: NOW });
      await createOrder(prisma, {
        customerId: adminCustomer.id,
        createdById: actors.admin.id,
        confirmedById: all.id,
      });
      await createAnnouncement(prisma, { createdById: all.id, target: 'OWNER' });
      const before = await tableCounts();

      const cases: [AdminUser, string[]][] = [
        [creator, ['CUSTOMER']],
        [credited, ['ORDER']],
        [announcer, ['ANNOUNCEMENT']],
        [all, ['CUSTOMER', 'ORDER', 'ANNOUNCEMENT']],
      ];
      for (const [staff, references] of cases) {
        await purge('admin', 'staff', staff.id)
          .expect(409)
          .expect(apiError('STAFF_IN_USE', { references }));
      }
      expect(await tableCounts()).toEqual(before);
      const trash = await list('admin', 'staff', '&pageSize=100').expect(200);
      const trashIds = (trash.body as { items: { id: string }[] }).items.map((item) => item.id);
      expect(trashIds).toEqual(expect.arrayContaining(cases.map(([staff]) => staff.id)));
    });

    it('purges a plan and a discount code without orders, refuses those with orders', async () => {
      const customer = await createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: NOW });
      const [p1, p2, d1, d2] = await Promise.all([
        createPlan(prisma, { name: 'P1', deletedAt: NOW }),
        createPlan(prisma, { name: 'P2', deletedAt: NOW }),
        createDiscountCode(prisma, { code: 'D1PURGE', deletedAt: NOW }),
        createDiscountCode(prisma, { code: 'D2PURGE', deletedAt: NOW }),
      ]);
      // Đơn của khách đã ở thùng rác vẫn chặn.
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: actors.staffA.id,
        planId: p2.id,
        discountCodeId: d2.id,
      });

      let before = await tableCounts();
      await purge('admin', 'plan', p1.id).expect(204);
      expect(changed(before, await tableCounts())).toEqual({ plan: -1, auditLog: 1 });
      before = await tableCounts();
      await purge('admin', 'plan', p2.id).expect(409).expect(apiError('PLAN_HAS_ORDERS'));
      expect(await tableCounts()).toEqual(before);

      await purge('admin', 'discount', d1.id).expect(204);
      expect(changed(before, await tableCounts())).toEqual({ discountCode: -1, auditLog: 1 });
      before = await tableCounts();
      await purge('admin', 'discount', d2.id)
        .expect(409)
        .expect(apiError('DISCOUNT_CODE_HAS_ORDERS'));
      expect(await tableCounts()).toEqual(before);

      expect(await auditRows(AuditAction.PLAN_PURGE, p1.id)).toEqual([
        expect.objectContaining({
          before: { name: 'P1', durationValue: 1, durationUnit: 'MONTH', price: 100_000 },
        }),
      ]);
      expect(await auditRows(AuditAction.DISCOUNT_CODE_PURGE, d1.id)).toEqual([
        expect.objectContaining({
          before: { code: 'D1PURGE', type: 'PERCENT', value: 10, usedCount: 0 },
        }),
      ]);
      const [plans, codes] = await Promise.all([
        list('admin', 'plan', '&pageSize=100').expect(200),
        list('admin', 'discount', '&pageSize=100').expect(200),
      ]);
      const idsOf = (res: request.Response) =>
        (res.body as { items: { id: string }[] }).items.map((item) => item.id);
      expect(idsOf(plans)).toContain(p2.id);
      expect(idsOf(plans)).not.toContain(p1.id);
      expect(idsOf(codes)).toContain(d2.id);
      expect(idsOf(codes)).not.toContain(d1.id);
    });

    it('refuses a plan that is still the current plan of a customer', async () => {
      const plan = await createPlan(prisma, { deletedAt: NOW });
      await createCustomer(prisma, {
        ownerId: actors.staffB.id,
        currentPlanId: plan.id,
        deletedAt: NOW,
      });
      await purge('admin', 'plan', plan.id).expect(409).expect(apiError('PLAN_HAS_ORDERS'));
    });

    it('purges an announcement', async () => {
      const announcement = await createAnnouncement(prisma, {
        createdById: actors.staffA.id,
        target: 'OWNER',
        deletedAt: NOW,
      });
      const before = await tableCounts();
      await purge('admin', 'announcement', announcement.id).expect(204);
      expect(changed(before, await tableCounts())).toEqual({ announcement: -1, auditLog: 1 });
      expect(await auditRows(AuditAction.ANNOUNCEMENT_PURGE, announcement.id)).toEqual([
        expect.objectContaining({
          actorId: actors.admin.id,
          entityType: AuditEntityType.ANNOUNCEMENT,
          before: { title: announcement.title, target: 'OWNER', planId: null },
        }),
      ]);
      // Thông báo chưa xóa mềm: 404.
      const live = await createAnnouncement(prisma, { createdById: actors.admin.id });
      await purge('admin', 'announcement', live.id).expect(404).expect(apiError('NOT_FOUND'));
    });
  });
});
