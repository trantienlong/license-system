import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  CUSTOMER_STATUS_LABELS,
  CustomerStatusFilter,
  ERROR_MESSAGES,
  type CustomerList,
  type CustomerListItem,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import {
  type Customer,
  NotificationType,
  OrderStatus,
  type Prisma,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createOrder, createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, jsonBody, readXlsx } from './support/xlsx';

/*
 * Xuất Excel (Story 6.1): `format=xlsx` của bảy danh sách phân trang. Dữ liệu tạo thẳng qua Prisma,
 * đồng hồ đứng yên lúc 00:30 ngày 04/12/2026 giờ VN, `warnDays` 2. File đọc lại bằng `exceljs` (e2e
 * chạy với `TZ=UTC`). Giới hạn 50.000 dòng ở `exports-limit.e2e-spec.ts`; lỗi giữa chừng ở unit test
 * của `ExportService`.
 */

/** 2026-12-03T17:30:00Z = 00:30 ngày 04/12/2026 giờ VN. */
const NOW = new Date('2026-12-03T17:30:00.000Z');
/** 23:59:59 ngày 05/12 giờ VN: còn 1 ngày, sắp hết hạn với `warnDays` 2. */
const SOON = new Date('2026-12-05T16:59:59.000Z');
/** 23:59:59 ngày 31/01/2027 giờ VN: đang hoạt động. */
const LATER = new Date('2027-01-31T16:59:59.000Z');
/** 23:59:59 ngày 03/12 giờ VN (TCCN 1): vừa hết hạn. */
const JUST_EXPIRED = new Date('2026-12-03T16:59:59.000Z');
/** 23:59:59 ngày 30/11 giờ VN: đã hết hạn. */
const EXPIRED = new Date('2026-11-30T16:59:59.000Z');

const CUSTOMERS_URL = '/api/admin/customers';
const ORDERS_URL = '/api/admin/orders';
const AUDIT_URL = '/api/admin/audit-logs';

const A_COUNT = 120;
const STAFF_HEADERS = [
  'Mã',
  'Họ tên',
  'Username',
  'Gói',
  'Hết hạn',
  'Số ngày còn lại',
  'Trạng thái',
  'Máy đang dùng',
  'Máy tối đa',
  'Đăng nhập cuối',
];
const ADMIN_HEADERS = [...STAFF_HEADERS, 'Người tạo', 'Người phụ trách'];

type Role = 'staffA' | 'staffB' | 'admin';
const ROLES: readonly Role[] = ['staffA', 'staffB', 'admin'];

const FORBIDDEN = {
  error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
};

function withXlsx(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}format=xlsx`;
}

function reply(res: request.Response): { status: number; body: unknown } {
  return { status: res.status, body: res.body as unknown };
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): string[] {
  const error = (body as { error: { code: string; details: { fields: { field: string }[] } } })
    .error;
  expect(error.code).toBe('VALIDATION_ERROR');
  return error.details.fields.map((item) => item.field);
}

function pad(n: number, size = 3): string {
  return String(n).padStart(size, '0');
}

describe('Excel exports (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  /** Khách của A, theo thứ tự tạo (`KHA000` … `KHA119`). */
  let customersA: Customer[];
  /** Khách của B: `KHB000` sắp hết hạn, `KHB001` đang hoạt động. */
  let customersB: Customer[];
  /** Khách của ADMIN, vừa hết hạn (TCCN 1). */
  let customerC: Customer;
  let ac1TransferCode: string;
  const goneActorId = randomUUID();

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** Tải file bằng `role`, trả phản hồi (body `Buffer`). */
  const download = (role: Role, url: string) => asBuffer(clientOf(role).get(withXlsx(url)));

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const { admin, staffA, staffB } = actors;
    await prisma.setting.create({ data: { key: 'license', value: { warnDays: 2 } } });
    const plan = await createPlan(prisma, { name: 'Gói 1 tháng' });

    // A: 120 khách. KHA000, KHA001 sắp hết hạn; KHA002 bị khóa; KHA003 dùng thử; KHA004 hết hạn;
    // còn lại đang hoạt động hoặc chờ thanh toán.
    customersA = await Promise.all(
      Array.from({ length: A_COUNT }, (_, i) =>
        createCustomer(prisma, {
          ownerId: staffA.id,
          code: `KHA${pad(i)}`,
          username: `khach.a${i}`,
          fullName: `Khách A ${i}`,
          phone: `0911 000 ${pad(i)}`,
          currentPlanId: i % 2 === 0 ? plan.id : null,
          expiresAt: i < 2 ? SOON : i === 4 ? EXPIRED : i % 3 === 0 && i > 4 ? null : LATER,
          isTrial: i === 3,
          locked: i === 2,
        }),
      ),
    );
    customersB = await Promise.all([
      createCustomer(prisma, {
        ownerId: staffB.id,
        code: 'KHB000',
        username: 'khach.b0',
        expiresAt: SOON,
      }),
      createCustomer(prisma, {
        ownerId: staffB.id,
        code: 'KHB001',
        username: 'khach.b1',
        expiresAt: LATER,
      }),
    ]);
    customerC = await createCustomer(prisma, {
      ownerId: admin.id,
      code: 'KHC000',
      username: 'khach.c0',
      fullName: 'Khách của Admin',
      expiresAt: JUST_EXPIRED,
      currentPlanId: plan.id,
    });

    const customerA = customersA[0]!;
    const customerB = customersB[0]!;
    // TCCN 1: đơn của khách C, thực thu 1.234.567 trả lúc 23:30 ngày 03/12 giờ VN.
    const ac1 = await createOrder(prisma, {
      customerId: customerC.id,
      createdById: admin.id,
      confirmedById: admin.id,
      planId: plan.id,
      amountDue: 1_234_567,
      amountReceived: 1_234_567,
      paidAt: new Date('2026-12-03T16:30:00.000Z'),
      createdAt: new Date('2026-12-03T10:00:00.000Z'),
    });
    ac1TransferCode = ac1.transferCode;
    // TCCN 3: khách của A có 2 đơn hoàn tất, 1 đơn chờ; khách của B có 1 đơn hoàn tất.
    for (const [day, status] of [
      ['01', OrderStatus.COMPLETED],
      ['02', OrderStatus.COMPLETED],
      ['03', OrderStatus.PENDING],
    ] as const) {
      await createOrder(prisma, {
        customerId: customerA.id,
        createdById: staffA.id,
        status,
        paidAt: status === OrderStatus.COMPLETED ? new Date(`2026-12-${day}T05:00:00.000Z`) : null,
        createdAt: new Date(`2026-12-${day}T04:00:00.000Z`),
      });
    }
    await createOrder(prisma, {
      customerId: customerB.id,
      createdById: staffB.id,
      paidAt: new Date('2026-12-02T05:00:00.000Z'),
      createdAt: new Date('2026-12-02T04:00:00.000Z'),
    });

    // Nhật ký: 7 dòng STAFF_CREATE trong ngày 02/12 giờ VN, hai dòng hai bên ranh giới ngày, một dòng
    // hệ thống, một dòng của người đã bị xóa hẳn, ba dòng của khách A.
    const audit: Prisma.AuditLogCreateManyInput[] = [
      ...Array.from({ length: 7 }, (_, i) => ({
        createdAt: new Date(Date.UTC(2026, 11, 1, 17 + i * 3, 0, 0)),
        actorId: admin.id,
        actorRole: 'ADMIN' as const,
        action: AuditAction.STAFF_CREATE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: `staff-${i}`,
        after: { username: `nv${i}` },
      })),
      {
        createdAt: new Date('2026-12-01T16:59:59.999Z'),
        actorId: admin.id,
        action: AuditAction.STAFF_CREATE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: 'staff-before',
      },
      {
        createdAt: new Date('2026-12-02T17:00:00.000Z'),
        actorId: admin.id,
        action: AuditAction.STAFF_CREATE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: 'staff-after',
      },
      {
        createdAt: new Date('2026-11-20T03:00:00.000Z'),
        actorId: null,
        action: AuditAction.ADMIN_SEED,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: 'seed',
      },
      {
        createdAt: new Date('2026-11-21T03:00:00.000Z'),
        actorId: goneActorId,
        actorRole: 'STAFF',
        action: AuditAction.STAFF_UPDATE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: 'gone',
      },
      ...[AuditAction.CUSTOMER_CREATE, AuditAction.CUSTOMER_UPDATE, AuditAction.CUSTOMER_LOCK].map(
        (action, i) => ({
          createdAt: new Date(Date.UTC(2026, 10, 25 + i, 3, 0, 0)),
          actorId: staffA.id,
          actorRole: 'STAFF' as const,
          action,
          entityType: AuditEntityType.CUSTOMER,
          entityId: customerA.id,
          customerId: customerA.id,
        }),
      ),
    ];
    await prisma.auditLog.createMany({ data: audit });

    // Thông báo: hai của A (một về khách A), một của B, một của ADMIN.
    let key = 0;
    const notify = (recipientId: string, customerId: string | null) =>
      prisma.notification.create({
        data: {
          recipientId,
          customerId,
          type: customerId ? NotificationType.EXPIRING_SOON : NotificationType.SYSTEM,
          title: 'Thông báo',
          body: `Nội dung ${(key += 1)}`,
          dedupeKey: `EXPORT:${key}`,
        },
      });
    await notify(staffA.id, customerA.id);
    await notify(staffA.id, null);
    await notify(staffB.id, customerB.id);
    await notify(admin.id, null);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  /** Mọi khách của `role` qua JSON (hai trang 100 dòng), theo `sort`. */
  async function jsonCustomers(role: Role, query = ''): Promise<CustomerListItem[]> {
    const items: CustomerListItem[] = [];
    for (const page of [1, 2]) {
      const res = await clientOf(role).get(
        `${CUSTOMERS_URL}?pageSize=100&page=${page}${query ? `&${query}` : ''}`,
      );
      expect(res.status).toBe(200);
      items.push(...(res.body as CustomerList).items);
    }
    return items;
  }

  describe('TCCN 1: file name, money and VN time', () => {
    it('sends khach-hang with the VN date of the clock, the header row and the VN expiry', async () => {
      const res = await download('admin', CUSTOMERS_URL);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="khach-hang_2026-12-04.xlsx"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Khách hàng');
      expect(sheet.headers).toEqual(ADMIN_HEADERS);
      const index = column(sheet, 'Mã').indexOf('KHC000');
      expect(index).toBeGreaterThanOrEqual(0);
      const expiry = sheet.worksheet.getCell(index + 2, 5);
      expect(expiry.value).toEqual(new Date('2026-12-03T23:59:59.000Z'));
      expect(expiry.numFmt).toBe('dd/mm/yyyy hh:mm');
      expect(sheet.rows[index]).toEqual([
        'KHC000',
        'Khách của Admin',
        'khach.c0',
        'Gói 1 tháng',
        new Date('2026-12-03T23:59:59.000Z'),
        -1,
        'Hết hạn',
        0,
        1,
        null,
        'Quản trị viên phạm vi',
        'Quản trị viên phạm vi',
      ]);
    });

    it('sends don-hang with the received amount as a #,##0 number and the VN payment time', async () => {
      const res = await download('admin', ORDERS_URL);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="don-hang_2026-12-04.xlsx"',
      );
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Đơn hàng');
      expect(sheet.headers).toEqual([
        'Mã CK',
        'Mã khách',
        'Khách',
        'Loại',
        'Gói / thời hạn',
        'Thực thu',
        'Trạng thái',
        'Người tạo',
        'Người xác nhận',
        'Ngày tạo',
        'Ngày thu',
      ]);
      const index = column(sheet, 'Mã CK').indexOf(ac1TransferCode);
      const amount = sheet.worksheet.getCell(index + 2, 6);
      expect(amount.value).toBe(1_234_567);
      expect(amount.numFmt).toBe('#,##0');
      const paid = sheet.worksheet.getCell(index + 2, 11);
      expect(paid.value).toEqual(new Date('2026-12-03T23:30:00.000Z'));
      expect(paid.numFmt).toBe('dd/mm/yyyy hh:mm');
      expect(sheet.rows[index]!.slice(1, 9)).toEqual([
        'KHC000',
        'Khách của Admin',
        'Mua mới',
        'Gói 1 tháng',
        1_234_567,
        'Hoàn tất',
        'Quản trị viên phạm vi',
        'Quản trị viên phạm vi',
      ]);
    });
  });

  describe('TCCN 2: customers by filter and scope', () => {
    it('gives A the 2 customers expiring soon', async () => {
      const sheet = await readXlsx(
        (await download('staffA', `${CUSTOMERS_URL}?status=EXPIRING_SOON`)).body,
      );

      expect(column(sheet, 'Mã').sort()).toEqual(['KHA000', 'KHA001']);
    });

    it('ignores page and pageSize: all 120 customers of A, in the order of the list', async () => {
      const res = await download('staffA', `${CUSTOMERS_URL}?page=1&pageSize=20`);
      const sheet = await readXlsx(res.body);
      const json = await jsonCustomers('staffA');

      expect(sheet.rows).toHaveLength(A_COUNT);
      expect(column(sheet, 'Mã')).toEqual(json.map((item) => item.code));
      // Trạng thái và số ngày còn lại giống hệt danh sách JSON cùng lúc.
      expect(column(sheet, 'Trạng thái')).toEqual(
        json.map((item) => CUSTOMER_STATUS_LABELS[item.status]),
      );
      expect(column(sheet, 'Số ngày còn lại')).toEqual(json.map((item) => item.daysLeft));
      // STAFF không có cột Người tạo, Người phụ trách.
      expect(sheet.headers).toEqual(STAFF_HEADERS);
    });

    it('follows the sort of the list', async () => {
      const sheet = await readXlsx(
        (await download('staffA', `${CUSTOMERS_URL}?sort=code:desc&pageSize=500`)).body,
      );
      const json = await jsonCustomers('staffA', 'sort=code:desc');

      expect(column(sheet, 'Mã')).toEqual(json.map((item) => item.code));
      expect(column(sheet, 'Mã')[0]).toBe(`KHA${pad(A_COUNT - 1)}`);
    });

    it('gives B no customer of A even with ownerId of A and the code of a customer of A', async () => {
      const res = await download('staffB', `${CUSTOMERS_URL}?ownerId=${actors.staffA.id}&q=KHA000`);

      expect(res.status).toBe(200);
      expect((await readXlsx(res.body)).rows).toEqual([]);
    });

    it('gives ADMIN the 3 customers expiring soon, with the creator and owner columns', async () => {
      const sheet = await readXlsx(
        (await download('admin', `${CUSTOMERS_URL}?status=EXPIRING_SOON`)).body,
      );

      expect(column(sheet, 'Mã').sort()).toEqual(['KHA000', 'KHA001', 'KHB000']);
      expect(sheet.headers).toEqual(ADMIN_HEADERS);
      expect(column(sheet, 'Người phụ trách').sort()).toEqual([
        'Nhân viên A',
        'Nhân viên A',
        'Nhân viên B',
      ]);
    });
  });

  describe('TCCN 3: orders and audit log', () => {
    it('gives A exactly its 2 completed orders', async () => {
      const sheet = await readXlsx(
        (await download('staffA', `${ORDERS_URL}?status=COMPLETED`)).body,
      );

      expect(column(sheet, 'Mã khách')).toEqual(['KHA000', 'KHA000']);
      expect(column(sheet, 'Trạng thái')).toEqual(['Hoàn tất', 'Hoàn tất']);
      expect(column(sheet, 'Người tạo')).toEqual(['Nhân viên A', 'Nhân viên A']);
    });

    it('gives ADMIN the 7 STAFF_CREATE rows of 02/12 VN, newest first', async () => {
      const url = `${AUDIT_URL}?action=STAFF_CREATE&from=2026-12-02&to=2026-12-02`;
      const res = await download('admin', url);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="nhat-ky_2026-12-04.xlsx"',
      );
      const sheet = await readXlsx(res.body);
      const json = (await clientOf('admin').get(url)).body as Paginated<{ id: string }>;

      expect(sheet.name).toBe('Nhật ký');
      expect(sheet.headers).toEqual([
        'ID',
        'Thời gian',
        'Người thực hiện',
        'Hành động',
        'Đối tượng',
        'Mã đối tượng',
        'IP',
        'Trước',
        'Sau',
      ]);
      expect(sheet.rows).toHaveLength(7);
      expect(column(sheet, 'ID')).toEqual(json.items.map((item) => item.id));
      expect(column(sheet, 'Mã đối tượng')).toEqual([6, 5, 4, 3, 2, 1, 0].map((i) => `staff-${i}`));
      // Ô ngày giờ mang giờ VN: dòng mới nhất 11:00Z ngày 02/12 = 18:00 ngày 02/12 giờ VN, dòng cũ
      // nhất 17:00Z ngày 01/12 = 00:00 ngày 02/12 giờ VN.
      const times = column(sheet, 'Thời gian') as Date[];
      expect(times[0]).toEqual(new Date('2026-12-02T18:00:00.000Z'));
      expect(times[6]).toEqual(new Date('2026-12-02T00:00:00.000Z'));
      expect(new Set(column(sheet, 'Hành động'))).toEqual(new Set(['Tạo nhân viên']));
      expect(column(sheet, 'Sau')[0]).toBe('{"username":"nv6"}');
    });

    it('names the system and a hard-deleted actor like the audit page', async () => {
      const sheet = await readXlsx((await download('admin', AUDIT_URL)).body);
      const actorsColumn = column(sheet, 'Người thực hiện');

      expect(actorsColumn).toContain('Hệ thống');
      expect(actorsColumn).toContain('Tài khoản đã xóa');
      expect(actorsColumn).toContain('Quản trị viên phạm vi (scope.admin)');
    });

    it('answers 403 to A, like the JSON list', async () => {
      const json = await clientOf('staffA').get(AUDIT_URL);
      const file = await download('staffA', AUDIT_URL);

      expect(reply(json)).toEqual({ status: 403, body: FORBIDDEN });
      expect(file.status).toBe(403);
      expect(file.headers['content-disposition']).toBeUndefined();
      expect(jsonBody(file)).toEqual(FORBIDDEN);
    });
  });

  describe('TCCN 5: bad parameters and unchanged JSON lists', () => {
    it.each([
      [`${CUSTOMERS_URL}?format=csv`, 'format'],
      [`${CUSTOMERS_URL}?status=ABC&format=xlsx`, 'status'],
      [`${CUSTOMERS_URL}?format=xlsx&format=xlsx`, 'format'],
    ])('answers 400 VALIDATION_ERROR to %s, without a file', async (url, field) => {
      const res = await asBuffer(clientOf('staffA').get(url));

      expect(res.status).toBe(400);
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual([field]);
    });

    it('keeps the JSON shape of the customers, orders and audit lists', async () => {
      const customers = await clientOf('admin').get(CUSTOMERS_URL);
      expect(customers.status).toBe(200);
      expect(Object.keys(customers.body as object).sort()).toEqual([
        'counts',
        'items',
        'page',
        'pageSize',
        'total',
      ]);
      expect(customers.body).toMatchObject({ page: 1, pageSize: 20, total: A_COUNT + 3 });
      for (const url of [ORDERS_URL, AUDIT_URL]) {
        const res = await clientOf('admin').get(url);
        expect(res.status).toBe(200);
        expect(Object.keys(res.body as object).sort()).toEqual([
          'items',
          'page',
          'pageSize',
          'total',
        ]);
        expect(res.body).toMatchObject({ page: 1, pageSize: 20 });
      }
    });

    it.each([CUSTOMERS_URL, ORDERS_URL, AUDIT_URL, '/api/admin/staff', '/api/admin/notifications'])(
      'keeps the 100-row page cap of the JSON list %s, not of the file',
      async (url) => {
        const json = await clientOf('admin').get(`${url}?pageSize=500`);
        expect(json.status).toBe(400);
        expect(errorFields(json.body)).toEqual(['pageSize']);

        const file = await download('admin', `${url}?pageSize=500`);
        expect(file.status).toBe(200);
        expect(file.headers['content-type']).toBe(XLSX_TYPE);
      },
    );
  });

  describe('TCCN 7: the selected customers', () => {
    it('exports only the given ids, in the order of the sort', async () => {
      const ids = [customerC.id, customersA[5]!.id, customersB[0]!.id];
      const sheet = await readXlsx(
        (await download('admin', `${CUSTOMERS_URL}?ids=${ids.join(',')}&sort=code:desc`)).body,
      );

      expect(column(sheet, 'Mã')).toEqual(['KHC000', 'KHB000', 'KHA005']);
    });

    it('drops the ids out of the scope of the caller', async () => {
      const ids = [customersB[0]!.id, customersA[0]!.id, customersA[1]!.id];
      const sheet = await readXlsx(
        (await download('staffB', `${CUSTOMERS_URL}?ids=${ids.join(',')}`)).body,
      );

      expect(column(sheet, 'Mã')).toEqual(['KHB000']);
    });

    it('ignores ids in the JSON list', async () => {
      const res = await clientOf('admin').get(`${CUSTOMERS_URL}?ids=${customerC.id}`);

      expect(res.status).toBe(200);
      expect((res.body as CustomerList).total).toBe(A_COUNT + 3);
    });

    it.each([
      ['a malformed id', () => `${customersA[0]!.id},abc`],
      ['an empty list', () => ''],
      ['more than 100 ids', () => Array.from({ length: 101 }, () => customersA[0]!.id).join(',')],
    ])('answers 400 to %s', async (_name, ids) => {
      const res = await download('admin', `${CUSTOMERS_URL}?ids=${ids()}`);

      expect(res.status).toBe(400);
      expect(errorFields(jsonBody(res)).every((field) => field.startsWith('ids'))).toBe(true);
    });
  });

  describe('TCCN 8: every paginated list, by role', () => {
    interface Endpoint {
      url: () => string;
      file: string;
      expected: Record<Role, number>;
    }
    const ENDPOINTS: Endpoint[] = [
      {
        url: () => '/api/admin/staff',
        file: 'nhan-vien',
        expected: { staffA: 403, staffB: 403, admin: 200 },
      },
      {
        url: () => `${CUSTOMERS_URL}?status=ACTIVE`,
        file: 'khach-hang',
        expected: { staffA: 200, staffB: 200, admin: 200 },
      },
      {
        url: () => `${CUSTOMERS_URL}/${customersA[0]!.id}/orders`,
        file: 'don-hang',
        expected: { staffA: 200, staffB: 404, admin: 200 },
      },
      {
        url: () => `${CUSTOMERS_URL}/${customersA[0]!.id}/audit`,
        file: 'nhat-ky',
        expected: { staffA: 200, staffB: 404, admin: 200 },
      },
      {
        url: () => `${ORDERS_URL}?status=COMPLETED`,
        file: 'don-hang',
        expected: { staffA: 200, staffB: 200, admin: 200 },
      },
      {
        url: () => `${AUDIT_URL}?entityType=Customer`,
        file: 'nhat-ky',
        expected: { staffA: 403, staffB: 403, admin: 200 },
      },
      {
        url: () => '/api/admin/notifications',
        file: 'thong-bao',
        expected: { staffA: 200, staffB: 200, admin: 200 },
      },
    ];
    const cases = ENDPOINTS.flatMap((endpoint) =>
      ROLES.map((role) => ({ endpoint, role, status: endpoint.expected[role] })),
    );

    it.each(cases)(
      '$endpoint.file as $role → $status, file rows = JSON total',
      async ({ endpoint, role, status }) => {
        const url = endpoint.url();
        const json = await clientOf(role).get(url);
        const file = await download(role, url);

        expect(json.status).toBe(status);
        expect(file.status).toBe(status);
        if (status !== 200) {
          expect(file.headers['content-disposition']).toBeUndefined();
          expect(jsonBody(file)).toEqual(json.body);
          return;
        }
        expect(file.headers['content-type']).toBe(XLSX_TYPE);
        expect(file.headers['content-disposition']).toBe(
          `attachment; filename="${endpoint.file}_2026-12-04.xlsx"`,
        );
        const { total } = json.body as Paginated<unknown>;
        expect(total).toBeGreaterThan(0);
        expect((await readXlsx(file.body)).rows).toHaveLength(total);
      },
    );
  });

  describe('scope of the customer file (risk high)', () => {
    const codesOfA = () => new Set(customersA.map((customer) => customer.code));

    const SCOPE_CASES: [string, () => string][] = [
      ['ownerId of A', () => `ownerId=${actors.staffA.id}`],
      ['the code of a customer of A', () => 'q=KHA007'],
      ['the username of a customer of A', () => 'q=khach.a7'],
      ['the phone of a customer of A', () => `q=${encodeURIComponent('0911 000 007')}`],
      ['the expiry range of every customer', () => 'expiresFrom=2026-01-01&expiresTo=2027-12-31'],
      [
        'the ids of customers of A (and one of B)',
        () => `ids=${[...customersA.slice(0, 99), customersB[1]!].map((c) => c.id).join(',')}`,
      ],
      ...Object.values(CustomerStatusFilter).map((status): [string, () => string] => [
        `status ${status}`,
        () => `status=${status}`,
      ]),
    ];

    it.each(SCOPE_CASES)('gives B no customer of A with %s', async (_name, query) => {
      const res = await download('staffB', `${CUSTOMERS_URL}?${query()}`);
      expect(res.status).toBe(200);
      const codes = column(await readXlsx(res.body), 'Mã');

      expect(codes.filter((code) => codesOfA().has(code as string))).toEqual([]);
      expect(codes.every((code) => (code as string).startsWith('KHB'))).toBe(true);
    });

    it('still gives B its own customers with the same filters', async () => {
      const codes = column(
        await readXlsx((await download('staffB', `${CUSTOMERS_URL}?status=EXPIRING_SOON`)).body),
        'Mã',
      );

      expect(codes).toEqual(['KHB000']);
    });
  });
});
