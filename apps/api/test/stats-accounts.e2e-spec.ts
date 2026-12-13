import {
  ACCOUNT_SORTS,
  type AccountSort,
  type AccountSortField,
  type AccountStatsItem,
  ERROR_MESSAGES,
  EXPORT_MAX_ROWS,
  type Paginated,
  formatHours,
  minutesToHours,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { type Customer, OrderStatus, OrderType } from '../src/generated/prisma/client';
import { excelVnDate } from '../src/modules/exports/export.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { type CreateOrderInput, createCustomer, createOrder } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, jsonBody, readXlsx } from './support/xlsx';

/*
 * Thống kê theo tài khoản (Story 6.7): `GET /api/admin/stats/accounts` trên PostgreSQL thật, e2e chạy
 * với `TZ=UTC`. Đồng hồ đứng yên lúc 00:30 ngày 10/12/2026 giờ VN. Mỗi nhóm xóa hết `Order`,
 * `UsageDaily`, `Customer` rồi tạo dữ liệu của mình. Đơn, `UsageDaily`, `lastSeenAt` tạo thẳng qua
 * Prisma (cách ghi thuộc Story 2.9, 3.2, 3.3).
 */

// Nhóm 413 sinh 50.001 khách bằng `INSERT … generate_series`; máy bận thì lâu hơn.
jest.setTimeout(60_000);

/** 2026-12-09T17:30:00Z = 00:30 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-09T17:30:00.000Z');
const URL = '/api/admin/stats/accounts';
const FILE_NAME = 'tai-khoan_2026-12-10.xlsx';
const HEADERS = [
  'Mã',
  'Họ tên',
  'Tổng đã trả',
  'Số lần gia hạn',
  'Kích hoạt đầu',
  'Hết hạn',
  'Tổng giờ dùng',
  'Số lần đăng nhập',
  'Lần cuối online',
];
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

type Role = 'staffA' | 'staffB' | 'admin';

/** Ô ngày giờ đọc lại từ file: mang giờ VN (`excelVnDate`), trống thì null. */
function fileDate(iso: string | null): Date | null {
  return iso === null ? null : excelVnDate(new Date(iso));
}

/** Một dòng của file `tai-khoan` dựng từ JSON (giờ bằng `minutesToHours`). */
function fileRow(item: AccountStatsItem): unknown[] {
  return [
    item.code,
    item.fullName,
    item.totalPaid,
    item.renewals,
    fileDate(item.firstActivatedAt),
    fileDate(item.expiresAt),
    minutesToHours(item.usageMinutes),
    item.loginCount,
    fileDate(item.lastSeenAt),
  ];
}

/** Giá trị để so của một cột: ngày thành mili giây (null giữ null), còn lại giữ nguyên. */
function sortValue(item: AccountStatsItem, field: AccountSortField): number | string | null {
  switch (field) {
    case 'firstActivatedAt':
    case 'expiresAt':
    case 'lastSeenAt': {
      const value = item[field];
      return value === null ? null : Date.parse(value);
    }
    default:
      return item[field];
  }
}

function compareCodes(a: AccountStatsItem, b: AccountStatsItem): number {
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/**
 * Thứ tự mong đợi của `sort`, tính độc lập với SQL: theo cột và chiều, giá trị trống luôn cuối (cả
 * hai chiều), cùng giá trị thì theo mã tăng dần. Mã, tên là ASCII cùng độ dài nên so chuỗi của JS
 * cho cùng thứ tự với collation nào của PostgreSQL.
 */
function expectedOrder(items: readonly AccountStatsItem[], sort: AccountSort): AccountStatsItem[] {
  const [field, dir] = sort.split(':') as [AccountSortField, 'asc' | 'desc'];
  return [...items].sort((a, b) => {
    const va = sortValue(a, field);
    const vb = sortValue(b, field);
    if (va === null || vb === null) {
      if (va !== vb) {
        return va === null ? 1 : -1;
      }
      return compareCodes(a, b);
    }
    const order = va < vb ? -1 : va > vb ? 1 : 0;
    if (order !== 0) {
      return dir === 'asc' ? order : -order;
    }
    return compareCodes(a, b);
  });
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): string[] {
  const error = (
    body as {
      error: { code: string; message: string; details: { fields: { field: string }[] } };
    }
  ).error;
  expect(error.code).toBe('VALIDATION_ERROR');
  expect(error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  return error.details.fields.map(({ field }) => field);
}

describe('Account stats (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/accounts?<query>` bằng `role`, phải 200. */
  const stats = async (role: Role, query = ''): Promise<Paginated<AccountStatsItem>> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as Paginated<AccountStatsItem>;
  };

  /** File của `GET /stats/accounts?<query>&format=xlsx` bằng `role`, phải 200. */
  const exportFile = async (role: Role, query = '') => {
    const res = await asBuffer(clientOf(role).get(`${URL}?${query}&format=xlsx`));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_TYPE);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${FILE_NAME}"`);
    return readXlsx(res.body);
  };

  /** Một dòng `UsageDaily` (ngày VN `YYYY-MM-DD`). */
  const usage = (customer: Customer, date: string, minutes: number, sessions: number) =>
    prisma.usageDaily.create({
      data: { customerId: customer.id, date: new Date(`${date}T00:00:00.000Z`), minutes, sessions },
    });

  const order = (customer: Customer, input: Omit<CreateOrderInput, 'customerId' | 'createdById'>) =>
    createOrder(prisma, { customerId: customer.id, createdById: customer.ownerId, ...input });

  /** Xóa dữ liệu của nhóm trước: đơn, `UsageDaily`, khách. */
  const reset = async () => {
    await prisma.order.deleteMany();
    await prisma.usageDaily.deleteMany();
    await prisma.customer.deleteMany();
  };

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('TCCN 1: one row per customer in scope', () => {
    let k1: Customer;
    let k2: Customer;
    let k3: Customer;
    let deletedA: Customer;
    let k1Item: AccountStatsItem;
    let k2Item: AccountStatsItem;

    beforeAll(async () => {
      await reset();
      const { staffA, staffB, admin } = actors;
      // K1 của A: kích hoạt đầu 10:00 ngày 01/10/2026 VN, hết hạn 23:59:59 ngày 31/01/2027 VN,
      // online lần cuối 21:00 ngày 09/12/2026 VN.
      k1 = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khach K1',
        firstActivatedAt: new Date('2026-10-01T03:00:00.000Z'),
        expiresAt: new Date('2027-01-31T16:59:59.000Z'),
        lastSeenAt: new Date('2026-12-09T14:00:00.000Z'),
      });
      k2 = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khach K2' });
      k3 = await createCustomer(prisma, {
        ownerId: staffB.id,
        fullName: 'Khach K3',
        firstActivatedAt: new Date('2026-11-05T02:00:00.000Z'),
        expiresAt: new Date('2026-12-05T16:59:59.000Z'),
        lastSeenAt: new Date('2026-12-08T01:00:00.000Z'),
      });
      deletedA = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khach A da xoa',
        firstActivatedAt: new Date('2026-10-02T03:00:00.000Z'),
        expiresAt: new Date('2027-01-01T16:59:59.000Z'),
        lastSeenAt: new Date('2026-12-07T03:00:00.000Z'),
        deletedAt: new Date('2026-12-08T00:00:00.000Z'),
      });

      // K1: NEW 500.000 ₫ hoàn tất; RENEWAL 500.000 ₫ hoàn tất tính doanh số cho B (vẫn tính cho
      // khách); RENEWAL 1.000.000 ₫ đã void, RENEWAL chờ 300.000 ₫, RENEWAL đã hủy: không tính.
      await order(k1, {
        type: OrderType.NEW,
        amountDue: 500_000,
        creditedToId: staffA.id,
        paidAt: new Date('2026-10-01T03:00:00.000Z'),
      });
      await order(k1, {
        type: OrderType.RENEWAL,
        amountDue: 500_000,
        creditedToId: staffB.id,
        paidAt: new Date('2026-11-01T03:00:00.000Z'),
      });
      await order(k1, {
        type: OrderType.RENEWAL,
        status: OrderStatus.VOIDED,
        amountDue: 1_000_000,
        amountReceived: 1_000_000,
        creditedToId: staffA.id,
        paidAt: new Date('2026-11-15T03:00:00.000Z'),
        voidedById: admin.id,
        voidedAt: new Date('2026-11-16T03:00:00.000Z'),
        voidReason: 'Nhập nhầm',
      });
      await order(k1, { type: OrderType.RENEWAL, status: OrderStatus.PENDING, amountDue: 300_000 });
      await order(k1, {
        type: OrderType.RENEWAL,
        status: OrderStatus.CANCELLED,
        amountDue: 200_000,
        cancelledById: staffA.id,
        cancelledAt: new Date('2026-12-01T03:00:00.000Z'),
      });
      // K1: 150 phút, 3 phiên trên hai ngày.
      await usage(k1, '2026-12-08', 100, 2);
      await usage(k1, '2026-12-09', 50, 1);
      // K3 của B.
      await order(k3, { type: OrderType.NEW, amountDue: 700_000, creditedToId: staffB.id });
      await usage(k3, '2026-12-08', 45, 1);
      // Khách của A đã xóa mềm: có đơn và sử dụng nhưng không có dòng ở đâu.
      await order(deletedA, { type: OrderType.NEW, amountDue: 900_000 });
      await order(deletedA, { type: OrderType.RENEWAL, amountDue: 900_000 });
      await usage(deletedA, '2026-12-07', 600, 10);

      k1Item = {
        customerId: k1.id,
        code: k1.code,
        fullName: 'Khach K1',
        totalPaid: 1_000_000,
        renewals: 1,
        firstActivatedAt: '2026-10-01T03:00:00.000Z',
        expiresAt: '2027-01-31T16:59:59.000Z',
        usageMinutes: 150,
        loginCount: 3,
        lastSeenAt: '2026-12-09T14:00:00.000Z',
      };
      k2Item = {
        customerId: k2.id,
        code: k2.code,
        fullName: 'Khach K2',
        totalPaid: 0,
        renewals: 0,
        firstActivatedAt: null,
        expiresAt: null,
        usageMinutes: 0,
        loginCount: 0,
        lastSeenAt: null,
      };
    });

    it('gives A exactly K1 and K2 with every number, K2 at zero with empty dates (TCCN 1)', async () => {
      const body = await stats('staffA');

      expect(Object.keys(body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
      expect(body).toEqual({ items: [k1Item, k2Item], total: 2, page: 1, pageSize: 20 });
      // 150 phút là 2,5 giờ.
      expect(formatHours(body.items[0]!.usageMinutes)).toBe('2,5');
    });

    it('gives B only K3, also with staffId of A', async () => {
      const body = await stats('staffB');

      expect(body.total).toBe(1);
      expect(body.items).toEqual([
        {
          customerId: k3.id,
          code: k3.code,
          fullName: 'Khach K3',
          totalPaid: 700_000,
          renewals: 0,
          firstActivatedAt: '2026-11-05T02:00:00.000Z',
          expiresAt: '2026-12-05T16:59:59.000Z',
          usageMinutes: 45,
          loginCount: 1,
          lastSeenAt: '2026-12-08T01:00:00.000Z',
        },
      ]);
      expect(await stats('staffB', `staffId=${actors.staffA.id}`)).toEqual(body);
      expect(await stats('staffA', `staffId=${actors.staffB.id}`)).toEqual(await stats('staffA'));
    });

    it('gives ADMIN the 3 live customers, and the 2 of A with staffId of A', async () => {
      const all = await stats('admin');
      expect(all.total).toBe(3);
      expect(all.items.map((item) => item.customerId)).toEqual([k1.id, k2.id, k3.id]);
      expect(all.items.slice(0, 2)).toEqual([k1Item, k2Item]);

      const ofA = await stats('admin', `staffId=${actors.staffA.id}`);
      expect(ofA).toEqual(await stats('staffA'));
    });

    it('never shows the soft-deleted customer, nor counts it', async () => {
      for (const role of ['staffA', 'staffB', 'admin'] as const) {
        const text = JSON.stringify(await stats(role, 'pageSize=100'));
        expect(text).not.toContain(deletedA.id);
        expect(text).not.toContain(deletedA.code);
        const sheet = await exportFile(role);
        expect(column(sheet, 'Mã')).not.toContain(deletedA.code);
      }
      expect((await stats('admin', `staffId=${actors.staffA.id}`)).total).toBe(2);
    });

    it('writes K1 and K2 for A with VN dates and hours, and only K3 for B', async () => {
      const sheet = await exportFile('staffA');

      expect(sheet.name).toBe('Tài khoản');
      expect(sheet.headers).toEqual(HEADERS);
      expect(sheet.rows).toEqual([
        [
          k1.code,
          'Khach K1',
          1_000_000,
          1,
          new Date('2026-10-01T10:00:00.000Z'),
          new Date('2027-01-31T23:59:59.000Z'),
          2.5,
          3,
          new Date('2026-12-09T21:00:00.000Z'),
        ],
        [k2.code, 'Khach K2', 0, 0, null, null, 0, 0, null],
      ]);
      expect(sheet.rows).toEqual([k1Item, k2Item].map(fileRow));

      const ofB = await exportFile('staffB', `staffId=${actors.staffA.id}`);
      expect(column(ofB, 'Mã')).toEqual([k3.code]);
    });

    it.each([
      ['sort=abc', 'sort=abc', 'sort'],
      ['sort=createdAt:desc', 'sort=createdAt:desc', 'sort'],
      ['pageSize=101 in JSON', 'pageSize=101', 'pageSize'],
      ['staffId=abc', 'staffId=abc', 'staffId'],
      ['format=csv', 'format=csv', 'format'],
    ])('rejects %s with 400 VALIDATION_ERROR on that field', async (_name, query, field) => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
        expect(errorFields(res.body)).toEqual([field]);
      }
    });

    it('answers a JSON 400 and no file for an invalid sort with format=xlsx', async () => {
      const res = await asBuffer(actors.asAdmin().get(`${URL}?sort=abc&format=xlsx`));

      expect(res.status).toBe(400);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual(['sort']);
    });

    it('answers 401 without a token', async () => {
      await request(app.getHttpServer())
        .get(URL)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });
  });

  describe('TCCN 2, 4: 25 customers of A, every sort, pages and the Excel file', () => {
    /** Dòng mong đợi của 25 khách của A (theo thứ tự tạo). */
    let expectedA: AccountStatsItem[];
    let codesB: string[];

    /** Hoán vị của 0..24 (`k` nguyên tố cùng nhau với 25): mỗi cột một thứ tự khác. */
    const perm = (i: number, k: number, c: number) => (i * k + c) % 25;

    beforeAll(async () => {
      await reset();
      const { staffA, staffB } = actors;
      expectedA = [];
      for (let i = 0; i < 25; i += 1) {
        // Mỗi khách thứ 5 chưa kích hoạt (chưa có đơn); mỗi khách thứ 4 (từ khách 2) chưa từng
        // online (không có `UsageDaily`). Giá trị có thì khác nhau ở mọi cột.
        const activated = i % 5 !== 4;
        const online = i % 4 !== 1;
        const totalPaid = activated ? (perm(i, 11, 5) + 1) * 100_000 : 0;
        const renewals = activated ? perm(i, 3, 1) : 0;
        const usageMinutes = online ? (perm(i, 6, 4) + 1) * 30 : 0;
        const loginCount = online ? perm(i, 8, 9) + 1 : 0;
        const customer = await createCustomer(prisma, {
          ownerId: staffA.id,
          code: `KH7${String(i + 1).padStart(5, '0')}`,
          // Tên ASCII cùng tiền tố, số đệm 0, xáo khác thứ tự mã.
          fullName: `Tai khoan ${String(perm(i, 7, 3) + 1).padStart(2, '0')}`,
          firstActivatedAt: activated
            ? new Date(Date.UTC(2026, 0, 1, 3) + perm(i, 2, 7) * DAY_MS)
            : null,
          expiresAt: activated
            ? new Date(Date.UTC(2027, 0, 1, 16, 59, 59) + perm(i, 4, 2) * DAY_MS)
            : null,
          lastSeenAt: online ? new Date(Date.UTC(2026, 11, 1) + perm(i, 9, 11) * HOUR_MS) : null,
        });
        if (activated) {
          // Một đơn NEW và `renewals` đơn RENEWAL 1.000 ₫, tổng bằng `totalPaid`.
          await Promise.all([
            order(customer, { type: OrderType.NEW, amountDue: totalPaid - renewals * 1_000 }),
            ...Array.from({ length: renewals }, () =>
              order(customer, { type: OrderType.RENEWAL, amountDue: 1_000 }),
            ),
          ]);
        }
        if (online) {
          await usage(customer, '2026-12-08', 10, 1);
          await usage(customer, '2026-12-09', usageMinutes - 10, loginCount - 1);
        }
        expectedA.push({
          customerId: customer.id,
          code: customer.code,
          fullName: customer.fullName,
          totalPaid,
          renewals,
          firstActivatedAt: customer.firstActivatedAt?.toISOString() ?? null,
          expiresAt: customer.expiresAt?.toISOString() ?? null,
          usageMinutes,
          loginCount,
          lastSeenAt: customer.lastSeenAt?.toISOString() ?? null,
        });
      }
      // Hai khách của B.
      const b1 = await createCustomer(prisma, {
        ownerId: staffB.id,
        code: 'KH790001',
        fullName: 'Tai khoan B1',
        firstActivatedAt: new Date('2026-06-01T03:00:00.000Z'),
        expiresAt: new Date('2027-06-01T16:59:59.000Z'),
        lastSeenAt: new Date('2026-12-09T15:00:00.000Z'),
      });
      await order(b1, { type: OrderType.NEW, amountDue: 9_900_000 });
      await usage(b1, '2026-12-09', 900, 9);
      const b2 = await createCustomer(prisma, {
        ownerId: staffB.id,
        code: 'KH790002',
        fullName: 'Tai khoan B2',
      });
      codesB = [b1.code, b2.code];
    });

    it('seeds distinct values, with customers never activated and never online', () => {
      const present = <T>(values: (T | null)[]) => values.filter((value) => value !== null);
      expect(expectedA.filter((item) => item.firstActivatedAt === null)).toHaveLength(5);
      expect(expectedA.filter((item) => item.lastSeenAt === null)).toHaveLength(6);
      for (const field of ['firstActivatedAt', 'expiresAt', 'lastSeenAt'] as const) {
        const values = present(expectedA.map((item) => item[field]));
        expect(new Set(values).size).toBe(values.length);
      }
      for (const field of ['code', 'fullName'] as const) {
        expect(new Set(expectedA.map((item) => item[field])).size).toBe(25);
      }
      for (const field of ['totalPaid', 'renewals', 'usageMinutes', 'loginCount'] as const) {
        const values = expectedA.map((item) => item[field]).filter((value) => value > 0);
        expect(new Set(values).size).toBe(values.length);
      }
    });

    it.each(ACCOUNT_SORTS.map((sort) => [sort]))(
      'gives A the 25 rows in the order of %s, empty dates last, ties by code (TCCN 2)',
      async (sort: AccountSort) => {
        const body = await stats('staffA', `sort=${sort}&pageSize=100`);

        expect(body.total).toBe(25);
        expect(body.items.map((item) => item.code)).toEqual(
          expectedOrder(expectedA, sort).map((item) => item.code),
        );
        expect(body.items).toEqual(expectedOrder(expectedA, sort));
      },
    );

    it('pages: page 2 of 10 is rows 11 to 20 of code:asc, total 25 (TCCN 2)', async () => {
      const body = await stats('staffA', 'page=2&pageSize=10');

      expect(body).toEqual({
        items: expectedOrder(expectedA, 'code:asc').slice(10, 20),
        total: 25,
        page: 2,
        pageSize: 10,
      });
    });

    it('answers an empty page past the end with the right total', async () => {
      expect(await stats('staffA', 'page=9&pageSize=10')).toEqual({
        items: [],
        total: 25,
        page: 9,
        pageSize: 10,
      });
    });

    it('rejects sort=abc with 400 VALIDATION_ERROR on sort (TCCN 2)', async () => {
      const res = await actors.asStaff(actors.staffA).get(`${URL}?sort=abc`).expect(400);
      expect(errorFields(res.body)).toEqual(['sort']);
    });

    it('exports the 25 customers of A by total paid descending, as the JSON (TCCN 4)', async () => {
      const sheet = await exportFile('staffA', 'sort=totalPaid:desc');
      const json = await stats('staffA', 'sort=totalPaid:desc&pageSize=100');

      expect(sheet.name).toBe('Tài khoản');
      expect(sheet.headers).toEqual(HEADERS);
      expect(sheet.rows).toHaveLength(25);
      expect(sheet.rows).toEqual(json.items.map(fileRow));
      expect(column(sheet, 'Mã')).toEqual(
        expectedOrder(expectedA, 'totalPaid:desc').map((item) => item.code),
      );
      // Một dòng có đủ ngày: định dạng số của từng cột.
      const full = json.items.findIndex(
        (item) => item.firstActivatedAt !== null && item.lastSeenAt !== null,
      );
      expect(full).toBeGreaterThanOrEqual(0);
      const formats = Array.from(
        { length: HEADERS.length },
        (_, index) => sheet.worksheet.getCell(full + 2, index + 1).numFmt,
      );
      expect(formats.slice(2)).toEqual([
        '#,##0',
        '0',
        'dd/mm/yyyy hh:mm',
        'dd/mm/yyyy hh:mm',
        '0.0',
        '0',
        'dd/mm/yyyy hh:mm',
      ]);
    });

    it('ignores page and pageSize in the file', async () => {
      const sheet = await exportFile('staffA', 'sort=totalPaid:desc&page=3&pageSize=5');
      expect(sheet.rows).toHaveLength(25);
      const large = await exportFile('staffA', 'sort=code:desc&pageSize=500');
      expect(column(large, 'Mã')).toEqual(
        expectedOrder(expectedA, 'code:desc').map((item) => item.code),
      );
    });

    it('never puts a customer of A in the file of B (TCCN 4)', async () => {
      const sheet = await exportFile('staffB', `sort=totalPaid:desc&staffId=${actors.staffA.id}`);

      expect(column(sheet, 'Mã')).toEqual(codesB);
      const text = JSON.stringify(sheet.rows);
      for (const item of expectedA) {
        expect(text).not.toContain(item.code);
      }
    });

    it('gives ADMIN the 25 of A with staffId of A, and 27 without', async () => {
      const ofA = await stats(
        'admin',
        `staffId=${actors.staffA.id}&sort=lastSeenAt:desc&pageSize=100`,
      );
      expect(ofA.items).toEqual(expectedOrder(expectedA, 'lastSeenAt:desc'));
      expect((await stats('admin')).total).toBe(27);
      const sheet = await exportFile('admin', 'sort=code:asc');
      expect(sheet.rows).toHaveLength(27);
    });
  });

  describe('more than 50.000 customers match', () => {
    beforeAll(async () => {
      await reset();
      const owner = actors.staffB.id;
      const inserted = await prisma.$executeRaw`
        INSERT INTO "Customer" ("id", "code", "username", "passwordHash", "fullName",
                                "createdById", "ownerId", "updatedAt")
        SELECT gen_random_uuid(), 'KH6' || lpad(g::text, 6, '0'), 'tai.khoan.' || g,
               'not-a-real-hash', 'Khach ' || g, ${owner}::uuid, ${owner}::uuid, now()
        FROM generate_series(1, ${EXPORT_MAX_ROWS + 1}::int) AS g`;
      expect(inserted).toBe(EXPORT_MAX_ROWS + 1);
    });

    it('answers 413 EXPORT_TOO_LARGE in JSON, without a file, to ADMIN and B', async () => {
      for (const role of ['admin', 'staffB'] as const) {
        const res = await asBuffer(clientOf(role).get(`${URL}?format=xlsx`));

        expect(res.status).toBe(413);
        expect(res.headers['content-type']).toMatch(/^application\/json/);
        expect(res.headers['content-disposition']).toBeUndefined();
        expect(jsonBody(res)).toEqual({
          error: {
            code: 'EXPORT_TOO_LARGE',
            message: ERROR_MESSAGES.EXPORT_TOO_LARGE,
            details: { limit: EXPORT_MAX_ROWS },
          },
        });
      }
    });

    it('still pages the JSON, and gives A an empty file', async () => {
      const body = await stats('admin', 'pageSize=1');
      expect(body.total).toBe(EXPORT_MAX_ROWS + 1);
      expect(body.items.map((item) => item.code)).toEqual(['KH6000001']);

      const sheet = await exportFile('staffA');
      expect(sheet.headers).toEqual(HEADERS);
      expect(sheet.rows).toEqual([]);
    });
  });
});
