import {
  ERROR_MESSAGES,
  type Paginated,
  type RevenueStats,
  type RevenueTotals,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  type StaffItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  type Customer,
  type Order,
  OrderStatus,
  OrderType,
  type Plan,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateOrderInput,
  createCustomer,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, jsonBody, readXlsx } from './support/xlsx';

/*
 * Doanh thu và số lượng bán (Story 6.3): `GET /api/admin/stats/revenue` trên PostgreSQL thật, e2e
 * chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 12:00 ngày 15/12/2026 giờ VN. Mỗi nhóm TCCN xóa hết đơn rồi
 * tạo dữ liệu của mình (cùng tháng 12/2026), nên số của nhóm này không lẫn sang nhóm khác. Đơn tạo
 * thẳng qua Prisma với `creditedToId`, `paidAt` đặt rõ (cách chốt thuộc Story 2.9).
 */

/** 2026-12-15T05:00:00Z = 12:00 ngày 15/12/2026 giờ VN. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const URL = '/api/admin/stats/revenue';

const ZERO: RevenueTotals = {
  orders: 0,
  newCustomers: 0,
  renewals: 0,
  listTotal: 0,
  discount: 0,
  revenue: 0,
};

/** Mọi khóa được phép xuất hiện trong phản hồi: chỉ số tổng hợp, kỳ, gói. */
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'from',
  'to',
  'groupBy',
  'total',
  'rows',
  'plans',
  'period',
  'byPlan',
  'planId',
  'planName',
  ...Object.keys(ZERO),
]);

type Role = 'staffA' | 'staffB' | 'admin';

function totals(overrides: Partial<RevenueTotals>): RevenueTotals {
  return { ...ZERO, ...overrides };
}

/** Các chỉ số của một dòng hoặc của tổng, bỏ `period`, `byPlan`. */
function numbersOf(row: RevenueTotals): RevenueTotals {
  return {
    orders: row.orders,
    newCustomers: row.newCustomers,
    renewals: row.renewals,
    listTotal: row.listTotal,
    discount: row.discount,
    revenue: row.revenue,
  };
}

/** Mọi khóa của một giá trị JSON, ở mọi độ sâu. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => keysOf(item, into));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      into.add(key);
      keysOf(item, into);
    }
  }
  return into;
}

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

/** Bộ sinh số giả ngẫu nhiên có hạt giống (mulberry32): dữ liệu "ngẫu nhiên" nhưng lặp lại được. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('GET /api/admin/stats/revenue (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/revenue?<query>` bằng `role`, phải 200. */
  const stats = async (role: Role, query: string): Promise<RevenueStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as RevenueStats;
  };

  /** Đơn hoàn tất (mặc định) có `paidAt`, người được tính doanh số và người tạo đặt rõ. */
  const order = (input: CreateOrderInput & { paidAt: Date | null }): Promise<Order> =>
    createOrder(prisma, input);

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('TCCN 1, 4, 7: VN days, COMPLETED only, invalid params, Excel', () => {
    let customerA: Customer;
    let customerB: Customer;

    beforeAll(async () => {
      await prisma.order.deleteMany();
      const { staffA, staffB, admin } = actors;
      customerA = await createCustomer(prisma, { ownerId: staffA.id });
      customerB = await createCustomer(prisma, { ownerId: staffB.id });
      // Đ1: NEW, gốc 550.000, giảm 50.000, thực thu 500.000, 23:30 ngày 09/12 giờ VN (16:30Z).
      await order({
        customerId: customerA.id,
        createdById: staffA.id,
        creditedToId: staffA.id,
        type: OrderType.NEW,
        listPrice: 550_000,
        discountAmount: 50_000,
        amountDue: 500_000,
        amountReceived: 500_000,
        paidAt: new Date('2026-12-09T16:30:00.000Z'),
      });
      // Đ2: RENEWAL, gốc 300.000, thực thu 300.000, 00:30 ngày 10/12 giờ VN (17:30Z ngày 09/12).
      await order({
        customerId: customerB.id,
        createdById: staffB.id,
        creditedToId: staffB.id,
        type: OrderType.RENEWAL,
        listPrice: 300_000,
        amountDue: 300_000,
        amountReceived: 300_000,
        paidAt: new Date('2026-12-09T17:30:00.000Z'),
      });
      // Đ3: 1.000.000 trả 09/12 rồi bị void.
      await order({
        customerId: customerA.id,
        createdById: staffA.id,
        creditedToId: staffA.id,
        status: OrderStatus.VOIDED,
        amountDue: 1_000_000,
        amountReceived: 1_000_000,
        paidAt: new Date('2026-12-09T03:00:00.000Z'),
        voidedById: admin.id,
        voidedAt: new Date('2026-12-09T04:00:00.000Z'),
        voidReason: 'Nhầm',
      });
      // Đ4 chờ thanh toán, Đ5 đã hủy: có `paidAt` trong khoảng để chắc chắn bị loại vì trạng thái.
      await order({
        customerId: customerA.id,
        createdById: staffA.id,
        creditedToId: staffA.id,
        status: OrderStatus.PENDING,
        amountDue: 700_000,
        amountReceived: 700_000,
        paidAt: new Date('2026-12-09T05:00:00.000Z'),
      });
      await order({
        customerId: customerB.id,
        createdById: staffB.id,
        creditedToId: staffB.id,
        status: OrderStatus.CANCELLED,
        amountDue: 900_000,
        amountReceived: 900_000,
        paidAt: new Date('2026-12-10T05:00:00.000Z'),
      });
    });

    it('groups by VN day and leaves out VOIDED, PENDING and CANCELLED orders (TCCN 1)', async () => {
      const body = await stats('admin', 'from=2026-12-09&to=2026-12-10&groupBy=day');

      expect(body).toMatchObject({ from: '2026-12-09', to: '2026-12-10', groupBy: 'day' });
      expect(body.rows.map((row) => [row.period, numbersOf(row)])).toEqual([
        [
          '2026-12-09',
          totals({
            orders: 1,
            newCustomers: 1,
            listTotal: 550_000,
            discount: 50_000,
            revenue: 500_000,
          }),
        ],
        ['2026-12-10', totals({ orders: 1, renewals: 1, listTotal: 300_000, revenue: 300_000 })],
      ]);
      expect(body.total).toEqual({
        orders: 2,
        newCustomers: 1,
        renewals: 1,
        listTotal: 850_000,
        discount: 50_000,
        revenue: 800_000,
      });
      // Không gói: một nhóm "Tự nhập" (planId null).
      expect(body.plans).toEqual([{ planId: null, planName: null }]);
      expect(body.rows.map((row) => row.byPlan)).toEqual([
        [{ planId: null, revenue: 500_000 }],
        [{ planId: null, revenue: 300_000 }],
      ]);
    });

    it('defaults groupBy to day', async () => {
      const body = await stats('admin', 'from=2026-12-09&to=2026-12-10');
      expect(body.groupBy).toBe('day');
      expect(body.rows.map((row) => row.period)).toEqual(['2026-12-09', '2026-12-10']);
    });

    it('gives STAFF their own numbers, even with staffId of someone else', async () => {
      const { staffA, staffB } = actors;
      const own = await stats('staffA', 'from=2026-12-09&to=2026-12-10');
      const withB = await stats('staffA', `from=2026-12-09&to=2026-12-10&staffId=${staffB.id}`);

      expect(withB).toEqual(own);
      expect(own.total).toEqual(
        totals({
          orders: 1,
          newCustomers: 1,
          listTotal: 550_000,
          discount: 50_000,
          revenue: 500_000,
        }),
      );
      expect(
        (await stats('staffB', `from=2026-12-09&to=2026-12-10&staffId=${staffA.id}`)).total,
      ).toEqual(totals({ orders: 1, renewals: 1, listTotal: 300_000, revenue: 300_000 }));
    });

    it('answers 200 with zeros on every row for a plan that does not exist (TCCN 4)', async () => {
      const body = await stats(
        'admin',
        'from=2026-12-09&to=2026-12-10&planId=0f0e0000-0000-4000-8000-000000000000',
      );
      expect(body.total).toEqual(ZERO);
      expect(body.rows).toEqual([
        { period: '2026-12-09', ...ZERO, byPlan: [] },
        { period: '2026-12-10', ...ZERO, byPlan: [] },
      ]);
      expect(body.plans).toEqual([]);
    });

    it('rejects from after to on to, with 400 VALIDATION_ERROR (TCCN 4)', async () => {
      const res = await actors.asAdmin().get(`${URL}?from=2026-12-10&to=2026-12-09`).expect(400);
      expect(errorFields(res.body)).toEqual([{ field: 'to', message: STATS_RANGE_ORDER_MESSAGE }]);
    });

    it.each([
      ['groupBy=week', 'from=2026-12-01&to=2026-12-31&groupBy=week', 'groupBy'],
      ['a missing from', 'to=2026-12-31', 'from'],
      ['a missing to', 'from=2026-12-01', 'to'],
      ['a date that does not exist', 'from=2026-02-30&to=2026-12-31', 'from'],
      ['staffId=abc', 'from=2026-12-01&to=2026-12-31&staffId=abc', 'staffId'],
      ['planId=abc', 'from=2026-12-01&to=2026-12-31&planId=abc', 'planId'],
      ['format=csv', 'from=2026-12-01&to=2026-12-31&format=csv', 'format'],
    ])('rejects %s with 400 VALIDATION_ERROR (TCCN 4)', async (_name, query, field) => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
        expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      }
    });

    it('rejects a range of more than 5.000 periods on to', async () => {
      const res = await actors
        .asAdmin()
        .get(`${URL}?from=1000-01-01&to=9999-12-31&groupBy=day`)
        .expect(400);
      expect(errorFields(res.body)).toEqual([
        { field: 'to', message: STATS_RANGE_TOO_LONG_MESSAGE },
      ]);
      // Cùng khoảng nhóm theo năm vẫn quá 5.000 kỳ; 13 năm nhóm theo ngày thì được.
      await actors.asAdmin().get(`${URL}?from=1000-01-01&to=9999-12-31&groupBy=year`).expect(400);
      const ok = await stats('admin', 'from=2014-01-01&to=2026-12-31&groupBy=day');
      expect(ok.rows).toHaveLength(4748);
      expect(ok.total.revenue).toBe(800_000);
    });

    it('answers 401 without a token', async () => {
      await request(app.getHttpServer())
        .get(`${URL}?from=2026-12-09&to=2026-12-10`)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });

    it('exports doanh-thu with one row per period, a total row and #,##0 money (TCCN 7)', async () => {
      const query = 'from=2026-12-09&to=2026-12-10&groupBy=day';
      const json = await stats('admin', query);
      const res = await asBuffer(actors.asAdmin().get(`${URL}?${query}&format=xlsx`));

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="doanh-thu_2026-12-15.xlsx"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Doanh thu');
      expect(sheet.headers).toEqual([
        'Kỳ',
        'Số đơn',
        'Khách mới',
        'Lượt gia hạn',
        'Tổng gốc',
        'Giảm giá',
        'Thực thu',
      ]);
      expect(sheet.rows).toEqual([
        ['09/12/2026', 1, 1, 0, 550_000, 50_000, 500_000],
        ['10/12/2026', 1, 0, 1, 300_000, 0, 300_000],
        ['Tổng', 2, 1, 1, 850_000, 50_000, 800_000],
      ]);
      // Số trùng với JSON cùng tham số.
      const asRow = (t: RevenueTotals) => [
        t.orders,
        t.newCustomers,
        t.renewals,
        t.listTotal,
        t.discount,
        t.revenue,
      ];
      expect(sheet.rows.map((row) => row.slice(1))).toEqual([
        ...json.rows.map(asRow),
        asRow(json.total),
      ]);
      for (let col = 5; col <= 7; col += 1) {
        for (let row = 2; row <= 4; row += 1) {
          expect(sheet.worksheet.getCell(row, col).numFmt).toBe('#,##0');
        }
      }
      expect(sheet.worksheet.getCell(2, 2).numFmt).toBe('0');
    });

    it('exports only the numbers of staff A for A, even with staffId of B (TCCN 7)', async () => {
      const res = await asBuffer(
        actors
          .asStaff(actors.staffA)
          .get(
            `${URL}?from=2026-12-09&to=2026-12-10&groupBy=day&staffId=${actors.staffB.id}&format=xlsx`,
          ),
      );

      expect(res.status).toBe(200);
      const sheet = await readXlsx(res.body);
      expect(sheet.rows).toEqual([
        ['09/12/2026', 1, 1, 0, 550_000, 50_000, 500_000],
        ['10/12/2026', 0, 0, 0, 0, 0, 0],
        ['Tổng', 1, 1, 0, 550_000, 50_000, 500_000],
      ]);
    });

    it('answers a JSON 400 and no file for invalid params with format=xlsx', async () => {
      const res = await asBuffer(
        actors.asAdmin().get(`${URL}?from=2026-12-10&to=2026-12-09&format=xlsx`),
      );
      expect(res.status).toBe(400);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual([
        { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
      ]);
    });
  });

  describe('TCCN 2: months, years and empty days in VN time', () => {
    beforeAll(async () => {
      await prisma.order.deleteMany();
      const { admin } = actors;
      const customer = await createCustomer(prisma, { ownerId: admin.id });
      // Đ6: 200.000, 23:30 ngày 31/12/2026 giờ VN. Đ7: 100.000, 00:30 ngày 01/01/2027 giờ VN.
      await order({
        customerId: customer.id,
        createdById: admin.id,
        creditedToId: admin.id,
        amountDue: 200_000,
        paidAt: new Date('2026-12-31T16:30:00.000Z'),
      });
      await order({
        customerId: customer.id,
        createdById: admin.id,
        creditedToId: admin.id,
        type: OrderType.RENEWAL,
        amountDue: 100_000,
        paidAt: new Date('2026-12-31T17:30:00.000Z'),
      });
    });

    it('puts Đ6 in 12/2026 and Đ7 in 01/2027', async () => {
      const body = await stats('admin', 'from=2026-12-01&to=2027-01-31&groupBy=month');
      expect(body.rows.map((row) => [row.period, row.orders, row.revenue])).toEqual([
        ['2026-12', 1, 200_000],
        ['2027-01', 1, 100_000],
      ]);
      expect(body.total.revenue).toBe(300_000);
    });

    it('puts Đ6 in 2026 and Đ7 in 2027', async () => {
      const body = await stats('admin', 'from=2026-01-01&to=2027-12-31&groupBy=year');
      expect(body.rows.map((row) => [row.period, row.orders, row.revenue])).toEqual([
        ['2026', 1, 200_000],
        ['2027', 1, 100_000],
      ]);
    });

    it('has the 5 days from 29/12/2026 to 02/01/2027, with zeros on days without orders', async () => {
      const body = await stats('admin', 'from=2026-12-29&to=2027-01-02&groupBy=day');
      expect(body.rows).toEqual([
        { period: '2026-12-29', ...ZERO, byPlan: [] },
        { period: '2026-12-30', ...ZERO, byPlan: [] },
        {
          period: '2026-12-31',
          ...totals({ orders: 1, newCustomers: 1, listTotal: 200_000, revenue: 200_000 }),
          byPlan: [{ planId: null, revenue: 200_000 }],
        },
        {
          period: '2027-01-01',
          ...totals({ orders: 1, renewals: 1, listTotal: 100_000, revenue: 100_000 }),
          byPlan: [{ planId: null, revenue: 100_000 }],
        },
        { period: '2027-01-02', ...ZERO, byPlan: [] },
      ]);
    });

    it('keeps the 00:00 VN boundary of a one-day range', async () => {
      expect((await stats('admin', 'from=2026-12-31&to=2026-12-31')).total.revenue).toBe(200_000);
      expect((await stats('admin', 'from=2027-01-01&to=2027-01-01')).total.revenue).toBe(100_000);
    });
  });

  describe('TCCN 3: plan and credited staff', () => {
    let planMonth: Plan;
    let planYear: Plan;
    let customerK: Customer;
    let customerA2: Customer;
    let customerAdmin: Customer;
    let deletedCustomerA: Customer;
    const orders: Order[] = [];

    /** Một thời điểm trong tháng 12/2026 giờ VN. */
    const DEC = (day: number) => new Date(Date.UTC(2026, 11, day, 3, 0, 0));
    const MONTH = 'from=2026-12-01&to=2026-12-31&groupBy=month';

    beforeAll(async () => {
      await prisma.order.deleteMany();
      const { staffA, staffB, admin } = actors;
      planMonth = await createPlan(prisma, { name: '1 tháng', price: 500_000 });
      planYear = await createPlan(prisma, {
        name: '1 năm',
        durationValue: 1,
        durationUnit: 'YEAR',
        price: 2_000_000,
      });
      customerK = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách K' });
      customerA2 = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách A2' });
      customerAdmin = await createCustomer(prisma, { ownerId: admin.id, fullName: 'Khách Admin' });
      deletedCustomerA = await createCustomer(prisma, {
        ownerId: staffA.id,
        fullName: 'Khách A đã xóa',
      });

      // Đ8: A xác nhận cho khách K của A (gói 1 tháng, 500.000).
      orders.push(
        await order({
          customerId: customerK.id,
          createdById: staffA.id,
          confirmedById: staffA.id,
          creditedToId: staffA.id,
          planId: planMonth.id,
          amountDue: 500_000,
          paidAt: DEC(3),
        }),
      );
      // Admin chuyển K sang B.
      await actors
        .asAdmin()
        .post('/api/admin/customers/transfer-owner')
        .send({ customerIds: [customerK.id], toStaffId: staffB.id })
        .expect(200)
        .expect({ transferred: 1 });
      // Đ9: B xác nhận (gói 1 năm, 2.000.000) cho K, giờ là khách của B.
      orders.push(
        await order({
          customerId: customerK.id,
          createdById: staffB.id,
          confirmedById: staffB.id,
          creditedToId: staffB.id,
          type: OrderType.RENEWAL,
          planId: planYear.id,
          amountDue: 2_000_000,
          paidAt: DEC(10),
        }),
      );
      // Đ10: A tạo (tự nhập thời hạn, không gói, 300.000), Admin xác nhận thay: tính cho A.
      orders.push(
        await order({
          customerId: customerA2.id,
          createdById: staffA.id,
          confirmedById: admin.id,
          creditedToId: staffA.id,
          amountDue: 300_000,
          paidAt: DEC(12),
        }),
      );
      // Đ11: Admin tạo và xác nhận (không gói, 100.000).
      orders.push(
        await order({
          customerId: customerAdmin.id,
          createdById: admin.id,
          confirmedById: admin.id,
          creditedToId: admin.id,
          amountDue: 100_000,
          paidAt: DEC(13),
        }),
      );
      // Đ12: gói 1 năm, 200.000, tính cho A, khách của A đã bị xóa mềm.
      orders.push(
        await order({
          customerId: deletedCustomerA.id,
          createdById: staffA.id,
          confirmedById: staffA.id,
          creditedToId: staffA.id,
          type: OrderType.RENEWAL,
          planId: planYear.id,
          amountDue: 200_000,
          paidAt: DEC(14),
        }),
      );
      await prisma.customer.update({
        where: { id: deletedCustomerA.id },
        data: { deletedAt: DEC(14) },
      });
      // Gói 1 năm bị xóa mềm sau khi bán: tên vẫn hiện.
      await prisma.plan.update({ where: { id: planYear.id }, data: { deletedAt: DEC(14) } });
    });

    it('credits A with Đ8, Đ10, Đ12 even after K moved to B, and with staffId of B', async () => {
      const { staffB } = actors;
      const own = await stats('staffA', MONTH);
      expect(own.total).toEqual(
        totals({
          orders: 3,
          newCustomers: 2,
          renewals: 1,
          listTotal: 1_000_000,
          revenue: 1_000_000,
        }),
      );
      expect(await stats('staffA', `${MONTH}&staffId=${staffB.id}`)).toEqual(own);
      expect(own.rows).toHaveLength(1);
      expect(own.rows[0]!.byPlan).toEqual([
        { planId: planYear.id, revenue: 200_000 },
        { planId: planMonth.id, revenue: 500_000 },
        { planId: null, revenue: 300_000 },
      ]);
    });

    it('credits B with Đ9 only', async () => {
      const body = await stats('staffB', MONTH);
      expect(body.total.revenue).toBe(2_000_000);
      expect(body.total.orders).toBe(1);
      expect(body.plans).toEqual([{ planId: planYear.id, planName: '1 năm' }]);
    });

    it('gives ADMIN every order, or filters by staff or plan', async () => {
      const { staffA, admin } = actors;
      const all = await stats('admin', MONTH);
      expect(all.total).toEqual(
        totals({
          orders: 5,
          newCustomers: 3,
          renewals: 2,
          listTotal: 3_100_000,
          revenue: 3_100_000,
        }),
      );
      // Theo tên gói (tiếng Việt), "Tự nhập" cuối; gói đã xóa mềm vẫn có tên.
      expect(all.plans).toEqual([
        { planId: planYear.id, planName: '1 năm' },
        { planId: planMonth.id, planName: '1 tháng' },
        { planId: null, planName: null },
      ]);
      expect(all.rows[0]!.byPlan).toEqual([
        { planId: planYear.id, revenue: 2_200_000 },
        { planId: planMonth.id, revenue: 500_000 },
        { planId: null, revenue: 400_000 },
      ]);
      expect((await stats('admin', `${MONTH}&staffId=${staffA.id}`)).total.revenue).toBe(1_000_000);
      expect((await stats('admin', `${MONTH}&staffId=${admin.id}`)).total.revenue).toBe(100_000);
      const month = await stats('admin', `${MONTH}&planId=${planMonth.id}`);
      expect(month.total.revenue).toBe(500_000);
      expect(month.plans).toEqual([{ planId: planMonth.id, planName: '1 tháng' }]);
      const aYear = await stats('admin', `${MONTH}&planId=${planYear.id}&staffId=${staffA.id}`);
      expect(aYear.total.revenue).toBe(200_000);
    });

    it('answers aggregate numbers only: no customer or order id or name', async () => {
      const customers = [customerK, customerA2, customerAdmin, deletedCustomerA];
      for (const role of ['staffA', 'staffB', 'admin'] as const) {
        const body = await stats(role, MONTH);
        for (const key of keysOf(body)) {
          expect(ALLOWED_KEYS.has(key)).toBe(true);
        }
        const text = JSON.stringify(body);
        for (const customer of customers) {
          expect(text).not.toContain(customer.id);
          expect(text).not.toContain(customer.fullName);
          expect(text).not.toContain(customer.code);
        }
        for (const item of orders) {
          expect(text).not.toContain(item.id);
          expect(text).not.toContain(item.transferCode);
        }
      }
    });

    it('matches GET /staff month revenue and order count for each staff, with random orders (risk high)', async () => {
      const { staffA, staffB, admin } = actors;
      const random = seededRandom(20261213);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
      const statuses = [
        OrderStatus.COMPLETED,
        OrderStatus.COMPLETED,
        OrderStatus.COMPLETED,
        OrderStatus.VOIDED,
        OrderStatus.PENDING,
        OrderStatus.CANCELLED,
      ];
      const credited = [staffA.id, staffB.id, admin.id, null];
      const customers = [customerK, customerA2, customerAdmin, deletedCustomerA];
      const plans = [planMonth.id, planYear.id, null];
      // Tháng hiện tại giờ VN của đồng hồ: [2026-11-30T17:00Z, 2026-12-31T17:00Z).
      const monthStart = Date.UTC(2026, 10, 30, 17);
      const monthEnd = Date.UTC(2026, 11, 31, 17);
      const paidAts = [
        // Sát hai mốc của tháng VN: 1 ms trước, đúng mốc, 1 ms trước mốc cuối, đúng mốc cuối.
        new Date(monthStart - 1),
        new Date(monthStart),
        new Date(monthEnd - 1),
        new Date(monthEnd),
        ...Array.from(
          { length: 36 },
          () => new Date(monthStart + Math.floor(random() * (monthEnd - monthStart))),
        ),
      ];
      for (const paidAt of paidAts) {
        const creditedToId = pick(credited);
        await order({
          customerId: pick(customers).id,
          createdById: creditedToId ?? admin.id,
          creditedToId,
          status: pick(statuses),
          type: pick([OrderType.NEW, OrderType.RENEWAL]),
          planId: pick(plans),
          discountAmount: pick([0, 10_000, 50_000]),
          amountDue: 1_000 * (1 + Math.floor(random() * 5_000)),
          paidAt,
        });
      }

      const staffList = await actors.asAdmin().get('/api/admin/staff?pageSize=100').expect(200);
      const items = (staffList.body as Paginated<StaffItem>).items;
      expect(items.map((item) => item.id).sort()).toEqual([staffA.id, staffB.id].sort());
      for (const item of items) {
        const body = await stats('admin', `${MONTH}&staffId=${item.id}`);
        expect([body.total.revenue, body.total.orders]).toEqual([
          item.monthRevenue,
          item.monthOrderCount,
        ]);
        // STAFF tự xem cũng ra cùng số.
        const role = item.id === staffA.id ? 'staffA' : 'staffB';
        expect((await stats(role, MONTH)).total).toEqual(body.total);
      }
      // Tổng của ADMIN = Σ theo từng người được tính doanh số (kể cả đơn không gắn ai).
      const all = await stats('admin', MONTH);
      const expected = await prisma.order.aggregate({
        where: {
          status: OrderStatus.COMPLETED,
          paidAt: { gte: new Date(monthStart), lt: new Date(monthEnd) },
        },
        _count: { _all: true },
        _sum: { amountReceived: true, listPrice: true, discountAmount: true },
      });
      expect(all.total).toMatchObject({
        orders: expected._count._all,
        revenue: expected._sum.amountReceived,
        listTotal: expected._sum.listPrice,
        discount: expected._sum.discountAmount,
      });
    });
  });
});
