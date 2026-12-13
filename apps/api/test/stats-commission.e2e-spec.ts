import {
  type CommissionRow,
  type CommissionStats,
  type CommissionTotals,
  ERROR_MESSAGES,
  type OrderItem,
  type RevenueStats,
  STATS_RANGE_ORDER_MESSAGE,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  type AdminUser,
  type Customer,
  type Order,
  OrderStatus,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createOrder } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, jsonBody, readXlsx } from './support/xlsx';

/*
 * Doanh số và hoa hồng nhân viên (Story 6.8): `GET /api/admin/stats/commission` trên PostgreSQL thật,
 * e2e chạy với `TZ=UTC`. Đồng hồ đứng yên lúc 12:00 ngày 20/12/2026 giờ VN. Dữ liệu TCCN 1: đơn chờ
 * tạo thẳng qua Prisma, xác nhận qua `POST /orders/:id/confirm` để `creditedToId` và `commissionRate`
 * được chốt đúng như Story 2.9; đơn void và đơn tháng 11 tạo thẳng.
 */

/** 2026-12-20T05:00:00Z = 12:00 ngày 20/12/2026 giờ VN. */
const NOW = new Date('2026-12-20T05:00:00.000Z');
const URL = '/api/admin/stats/commission';
const REVENUE_URL = '/api/admin/stats/revenue';
const DECEMBER = 'from=2026-12-01&to=2026-12-31';

const ZERO: CommissionTotals = { orders: 0, revenue: 0, commission: 0 };

/** Mọi khóa được phép xuất hiện trong phản hồi: khoảng, dòng theo người, số tổng hợp. */
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'from',
  'to',
  'rows',
  'total',
  'staffId',
  'fullName',
  'deleted',
  'rates',
  ...Object.keys(ZERO),
]);

type Role = 'staffA' | 'staffB' | 'admin';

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

describe('GET /api/admin/stats/commission (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/commission?<query>` bằng `role`, phải 200. */
  const stats = async (role: Role, query: string): Promise<CommissionStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`).expect(200);
    return res.body as CommissionStats;
  };

  /** Đặt tỉ lệ hoa hồng của nhân viên qua `PATCH /staff/:id` (Story 1.10). */
  const setRate = async (staff: Pick<AdminUser, 'id'>, commissionRate: number): Promise<void> => {
    await actors
      .asAdmin()
      .patch(`/api/admin/staff/${staff.id}`)
      .send({ commissionRate })
      .expect(200);
  };

  /** Xác nhận đã thu qua API (Story 2.9): người gọi, thực thu, ngày nhận (giờ VN). */
  const confirm = async (
    client: ScopeClient,
    order: Pick<Order, 'id'>,
    amountReceived: number,
    paidAt: string,
  ): Promise<OrderItem> => {
    const res = await client
      .post(`/api/admin/orders/${order.id}/confirm`)
      .send({ amountReceived, paymentMethod: 'BANK_TRANSFER', paidAt });
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.objectContaining({ status: 'COMPLETED' }),
    });
    return res.body as OrderItem;
  };

  /** Tổng thực thu và số đơn của `GET /stats/revenue?staffId=<id>` cùng khoảng (Story 6.3). */
  const revenueOf = async (staffId: string, range = DECEMBER) => {
    const res = await actors
      .asAdmin()
      .get(`${REVENUE_URL}?${range}&groupBy=month&staffId=${staffId}`)
      .expect(200);
    const { total } = res.body as RevenueStats;
    return { orders: total.orders, revenue: total.revenue };
  };

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('TCCN 1–4, 6: rows by credited staff with the locked rates', () => {
    let customerA: Customer;
    let customerB: Customer;
    let customerAdmin: Customer;
    const orders: Order[] = [];
    let rowA: CommissionRow;
    let rowB: CommissionRow;
    let rowAdmin: CommissionRow;

    beforeAll(async () => {
      await prisma.order.deleteMany();
      const { staffA, staffB, admin } = actors;
      await setRate(staffA, 10);
      await setRate(staffB, 12.5);
      customerA = await createCustomer(prisma, { ownerId: staffA.id, fullName: 'Khách của A' });
      customerB = await createCustomer(prisma, { ownerId: staffB.id, fullName: 'Khách của B' });
      customerAdmin = await createCustomer(prisma, {
        ownerId: admin.id,
        fullName: 'Khách của Admin',
      });
      const pending = async (customer: Customer, createdBy: AdminUser, amountDue: number) => {
        const order = await createOrder(prisma, {
          customerId: customer.id,
          createdById: createdBy.id,
          status: OrderStatus.PENDING,
          amountDue,
        });
        orders.push(order);
        return order;
      };
      const asA = actors.asStaff(staffA);
      const asB = actors.asStaff(staffB);

      // Đ1, Đ2: A xác nhận (10%). Đ1 trả đúng 00:00 ngày 01/12 giờ VN (mốc đầu của khoảng).
      await confirm(
        asA,
        await pending(customerA, staffA, 333_335),
        333_335,
        '2026-12-01T00:00:00+07:00',
      );
      await confirm(
        asA,
        await pending(customerA, staffA, 500_000),
        500_000,
        '2026-12-03T09:00:00+07:00',
      );
      // Đ3: A tạo, Admin xác nhận thay: tính cho A với tỉ lệ 10% của A.
      const d3 = await confirm(
        actors.asAdmin(),
        await pending(customerA, staffA, 100_005),
        100_005,
        '2026-12-05T10:00:00+07:00',
      );
      // Admin đổi tỉ lệ của A thành 15%, rồi A xác nhận Đ4.
      await setRate(staffA, 15);
      const d4 = await confirm(
        asA,
        await pending(customerA, staffA, 200_000),
        200_000,
        '2026-12-08T15:00:00+07:00',
      );
      // Đ5: B xác nhận (12,5%).
      await confirm(
        asB,
        await pending(customerB, staffB, 1_000_001),
        1_000_001,
        '2026-12-10T08:00:00+07:00',
      );
      // Đ6: Admin tạo và xác nhận: tính cho Admin, tỉ lệ 0.
      await confirm(
        actors.asAdmin(),
        await pending(customerAdmin, admin, 400_000),
        400_000,
        '2026-12-19T23:30:00+07:00',
      );
      // Đ7: đơn của A bị void (900.000, trả trong tháng 12).
      orders.push(
        await createOrder(prisma, {
          customerId: customerA.id,
          createdById: staffA.id,
          confirmedById: staffA.id,
          creditedToId: staffA.id,
          commissionRate: 10,
          status: OrderStatus.VOIDED,
          amountDue: 900_000,
          amountReceived: 900_000,
          paidAt: new Date('2026-12-04T03:00:00.000Z'),
          voidedById: admin.id,
          voidedAt: new Date('2026-12-04T04:00:00.000Z'),
          voidReason: 'Nhầm',
        }),
      );
      // Đ8: đơn của A, 200.000, 10%, trả lúc 23:30 ngày 30/11/2026 giờ VN.
      orders.push(
        await createOrder(prisma, {
          customerId: customerA.id,
          createdById: staffA.id,
          confirmedById: staffA.id,
          creditedToId: staffA.id,
          commissionRate: 10,
          amountDue: 200_000,
          paidAt: new Date('2026-11-30T16:30:00.000Z'),
        }),
      );

      // Dữ liệu đúng như story: Đ3 tính cho A với 10%, Đ4 với 15%.
      const stored = await prisma.order.findMany({
        where: { id: { in: [d3.id, d4.id] } },
        select: { id: true, creditedToId: true, commissionRate: true },
      });
      const byId = new Map(stored.map((row) => [row.id, row]));
      expect(byId.get(d3.id)).toMatchObject({ creditedToId: staffA.id });
      expect(Number(byId.get(d3.id)!.commissionRate)).toBe(10);
      expect(Number(byId.get(d4.id)!.commissionRate)).toBe(15);

      rowA = {
        staffId: staffA.id,
        fullName: staffA.fullName,
        deleted: false,
        orders: 4,
        revenue: 1_133_340,
        rates: [10, 15],
        commission: 123_334,
      };
      rowB = {
        staffId: staffB.id,
        fullName: staffB.fullName,
        deleted: false,
        orders: 1,
        revenue: 1_000_001,
        rates: [12.5],
        commission: 125_000,
      };
      rowAdmin = {
        staffId: admin.id,
        fullName: admin.fullName,
        deleted: false,
        orders: 1,
        revenue: 400_000,
        rates: [0],
        commission: 0,
      };
    });

    it('has one row per credited staff, Σ amount × locked rate rounded down once (TCCN 1)', async () => {
      const body = await stats('admin', DECEMBER);

      expect(body).toEqual({
        from: '2026-12-01',
        to: '2026-12-31',
        // Theo họ tên: "Nhân viên A", "Nhân viên B", "Quản trị viên phạm vi".
        rows: [rowA, rowB, rowAdmin],
        // Đ7 (void) và Đ8 (30/11 giờ VN) không được tính; làm tròn từng đơn sẽ ra 123.333 cho A.
        total: { orders: 6, revenue: 2_533_341, commission: 248_334 },
      });
    });

    it('matches GET /stats/revenue?staffId= for the revenue and orders of each row (risk high)', async () => {
      const body = await stats('admin', DECEMBER);
      for (const row of body.rows) {
        expect(await revenueOf(row.staffId)).toEqual({ orders: row.orders, revenue: row.revenue });
      }
      const all = await actors
        .asAdmin()
        .get(`${REVENUE_URL}?${DECEMBER}&groupBy=month`)
        .expect(200);
      const total = (all.body as RevenueStats).total;
      expect({ orders: total.orders, revenue: total.revenue }).toEqual({
        orders: body.total.orders,
        revenue: body.total.revenue,
      });
    });

    it('keeps every number after the rate of A changes to 20%; 30/11 has Đ8 at 10% (TCCN 2)', async () => {
      const before = await stats('admin', DECEMBER);
      await setRate(actors.staffA, 20);

      expect(await stats('admin', DECEMBER)).toEqual(before);
      expect(await stats('admin', 'from=2026-11-30&to=2026-11-30')).toEqual({
        from: '2026-11-30',
        to: '2026-11-30',
        rows: [{ ...rowA, orders: 1, revenue: 200_000, rates: [10], commission: 20_000 }],
        total: { orders: 1, revenue: 200_000, commission: 20_000 },
      });
    });

    it('gives STAFF their own row only, even with staffId of someone else (TCCN 3)', async () => {
      const { staffA, staffB } = actors;
      const ownTotalA = { orders: 4, revenue: 1_133_340, commission: 123_334 };

      const own = await stats('staffA', DECEMBER);
      expect(own).toEqual({ from: '2026-12-01', to: '2026-12-31', rows: [rowA], total: ownTotalA });
      expect(await stats('staffA', `${DECEMBER}&staffId=${staffB.id}`)).toEqual(own);
      expect(await stats('staffA', `${DECEMBER}&staffId=${actors.admin.id}`)).toEqual(own);

      const ownB = await stats('staffB', DECEMBER);
      expect(ownB).toEqual({
        from: '2026-12-01',
        to: '2026-12-31',
        rows: [rowB],
        total: { orders: 1, revenue: 1_000_001, commission: 125_000 },
      });
      expect(await stats('staffB', `${DECEMBER}&staffId=${staffA.id}`)).toEqual(ownB);
    });

    it('lets ADMIN filter by one staff, or by an id without orders (TCCN 3)', async () => {
      const { staffB, admin } = actors;
      const onlyB = await stats('admin', `${DECEMBER}&staffId=${staffB.id}`);
      expect(onlyB.rows).toEqual([rowB]);
      expect(onlyB.total).toEqual({ orders: 1, revenue: 1_000_001, commission: 125_000 });
      expect((await stats('admin', `${DECEMBER}&staffId=${admin.id}`)).rows).toEqual([rowAdmin]);
      // Chữ hoa vẫn là cùng người.
      expect((await stats('admin', `${DECEMBER}&staffId=${staffB.id.toUpperCase()}`)).rows).toEqual(
        [rowB],
      );
      expect(
        await stats('admin', `${DECEMBER}&staffId=0f0e0000-0000-4000-8000-000000000000`),
      ).toEqual({ from: '2026-12-01', to: '2026-12-31', rows: [], total: ZERO });
    });

    it('answers aggregate numbers by person only: no customer or order id or name (TCCN 3)', async () => {
      const customers = [customerA, customerB, customerAdmin];
      for (const role of ['staffA', 'staffB', 'admin'] as const) {
        for (const query of [DECEMBER, 'from=2026-11-01&to=2026-12-31']) {
          const body = await stats(role, query);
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
      }
    });

    it('answers no row and zero totals for a range without orders (TCCN 4)', async () => {
      for (const role of ['staffA', 'admin'] as const) {
        expect(await stats(role, 'from=2026-10-01&to=2026-10-31')).toEqual({
          from: '2026-10-01',
          to: '2026-10-31',
          rows: [],
          total: ZERO,
        });
      }
    });

    it('rejects from after to on to, with 400 VALIDATION_ERROR (TCCN 4)', async () => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?from=2026-12-31&to=2026-12-01`).expect(400);
        expect(errorFields(res.body)).toEqual([
          { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
        ]);
      }
    });

    it.each([
      ['a missing from', 'to=2026-12-31', 'from'],
      ['a missing to', 'from=2026-12-01', 'to'],
      ['a month 13', 'from=2026-13-01&to=2026-12-31', 'from'],
      ['a date that does not exist', 'from=2026-12-01&to=2026-02-30', 'to'],
      ['a date in another format', 'from=01/12/2026&to=2026-12-31', 'from'],
      ['staffId=abc', `${DECEMBER}&staffId=abc`, 'staffId'],
      ['format=csv', `${DECEMBER}&format=csv`, 'format'],
    ])('rejects %s with 400 VALIDATION_ERROR (TCCN 4)', async (_name, query, field) => {
      for (const role of ['staffA', 'admin'] as const) {
        const res = await clientOf(role).get(`${URL}?${query}`).expect(400);
        expect(errorFields(res.body).map((item) => item.field)).toEqual([field]);
      }
    });

    it('answers 401 without a token', async () => {
      await request(app.getHttpServer())
        .get(`${URL}?${DECEMBER}`)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });

    it('exports hoa-hong with the JSON rows, the rate labels, a total row and #,##0 money (TCCN 6)', async () => {
      const json = await stats('admin', DECEMBER);
      const res = await asBuffer(actors.asAdmin().get(`${URL}?${DECEMBER}&format=xlsx`));

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="hoa-hong_2026-12-20.xlsx"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Hoa hồng');
      expect(sheet.headers).toEqual(['Nhân viên', 'Số đơn', 'Thực thu', 'Tỉ lệ', 'Hoa hồng']);
      expect(sheet.rows).toEqual([
        ['Nhân viên A', 4, 1_133_340, '10% · 15%', 123_334],
        ['Nhân viên B', 1, 1_000_001, '12,5%', 125_000],
        ['Quản trị viên phạm vi', 1, 400_000, '0%', 0],
        ['Tổng', 6, 2_533_341, null, 248_334],
      ]);
      // Số trùng với JSON cùng tham số.
      const asRow = (t: CommissionTotals) => [t.orders, t.revenue, t.commission];
      expect(sheet.rows.map((row) => [row[1], row[2], row[4]])).toEqual([
        ...json.rows.map(asRow),
        asRow(json.total),
      ]);
      // Cộng tay cột Hoa hồng các dòng bằng dòng Tổng.
      const commissions = column(sheet, 'Hoa hồng') as number[];
      expect(commissions.slice(0, -1).reduce((sum, value) => sum + value, 0)).toBe(
        commissions.at(-1),
      );
      for (const col of [3, 5]) {
        for (let row = 2; row <= 5; row += 1) {
          expect(sheet.worksheet.getCell(row, col).numFmt).toBe('#,##0');
        }
      }
      expect(sheet.worksheet.getCell(2, 2).numFmt).toBe('0');
    });

    it('exports only the row and total of A for A, even with staffId of B (TCCN 6)', async () => {
      const res = await asBuffer(
        actors
          .asStaff(actors.staffA)
          .get(`${URL}?${DECEMBER}&staffId=${actors.staffB.id}&format=xlsx`),
      );

      expect(res.status).toBe(200);
      const sheet = await readXlsx(res.body);
      expect(sheet.rows).toEqual([
        ['Nhân viên A', 4, 1_133_340, '10% · 15%', 123_334],
        ['Tổng', 4, 1_133_340, null, 123_334],
      ]);
    });

    it('answers a JSON 400 and no file for invalid params with format=xlsx', async () => {
      const res = await asBuffer(
        actors.asAdmin().get(`${URL}?from=2026-12-31&to=2026-12-01&format=xlsx`),
      );
      expect(res.status).toBe(400);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(errorFields(jsonBody(res))).toEqual([
        { field: 'to', message: STATS_RANGE_ORDER_MESSAGE },
      ]);
    });
  });

  describe('deleted staff, orders without a credited staff, null rates', () => {
    let staffC: AdminUser;
    const MONTH = 'from=2026-12-01&to=2026-12-31';

    beforeAll(async () => {
      await prisma.order.deleteMany();
      const { staffA, admin } = actors;
      staffC = await createAdminUser(prisma, {
        username: 'commission.staff.c',
        fullName: 'Nhân viên C',
      });
      const customer = await createCustomer(prisma, { ownerId: staffA.id });
      const paidAt = new Date('2026-12-10T03:00:00.000Z');
      // Đơn của C (10%), rồi C bị xóa mềm: doanh số đã phát sinh vẫn có dòng.
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: staffC.id,
        creditedToId: staffC.id,
        commissionRate: 10,
        amountDue: 300_005,
        paidAt,
      });
      await prisma.adminUser.update({ where: { id: staffC.id }, data: { deletedAt: paidAt } });
      // Đơn hoàn tất không có người được tính doanh số: không vào dòng nào, không vào tổng.
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: admin.id,
        creditedToId: null,
        commissionRate: 10,
        amountDue: 700_000,
        paidAt,
      });
      // Đơn hoàn tất có tỉ lệ null: tính như 0.
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: staffA.id,
        creditedToId: staffA.id,
        commissionRate: null,
        amountDue: 250_000,
        paidAt,
      });
      await createOrder(prisma, {
        customerId: customer.id,
        createdById: staffA.id,
        creditedToId: staffA.id,
        commissionRate: 12.5,
        amountDue: 100_001,
        paidAt,
      });
    });

    it('keeps the row of a deleted staff, counts null rates as 0, skips orders without staff', async () => {
      const { staffA } = actors;
      const body = await stats('admin', MONTH);

      expect(body.rows).toEqual([
        {
          staffId: staffA.id,
          fullName: 'Nhân viên A',
          deleted: false,
          orders: 2,
          revenue: 350_001,
          rates: [0, 12.5],
          // floor(100.001 × 12,5 / 100) = floor(12.500,125).
          commission: 12_500,
        },
        {
          staffId: staffC.id,
          fullName: 'Nhân viên C',
          deleted: true,
          orders: 1,
          revenue: 300_005,
          rates: [10],
          // floor(300.005 × 10 / 100) = floor(30.000,5).
          commission: 30_000,
        },
      ]);
      expect(body.total).toEqual({ orders: 3, revenue: 650_006, commission: 42_500 });
      for (const row of body.rows) {
        expect(await revenueOf(row.staffId)).toEqual({ orders: row.orders, revenue: row.revenue });
      }
    });

    it('labels the deleted staff in the file, and the column sums to the total', async () => {
      const res = await asBuffer(actors.asAdmin().get(`${URL}?${MONTH}&format=xlsx`));

      expect(res.status).toBe(200);
      const sheet = await readXlsx(res.body);
      expect(sheet.rows).toEqual([
        ['Nhân viên A', 2, 350_001, '0% · 12,5%', 12_500],
        ['Nhân viên C (đã xóa)', 1, 300_005, '10%', 30_000],
        ['Tổng', 3, 650_006, null, 42_500],
      ]);
    });

    it('matches an exact Σ amount × rate / 100 rounded down per staff, with random orders (risk high)', async () => {
      const { staffA, staffB, admin } = actors;
      const random = seededRandom(20261220);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
      const customer = await createCustomer(prisma, { ownerId: staffB.id });
      const statuses = [
        OrderStatus.COMPLETED,
        OrderStatus.COMPLETED,
        OrderStatus.COMPLETED,
        OrderStatus.VOIDED,
        OrderStatus.PENDING,
        OrderStatus.CANCELLED,
      ];
      const credited = [staffA.id, staffB.id, admin.id, staffC.id, null];
      const rates = [null, 0, 5, 7.25, 10, 12.5, 15, 33.33, 99.99, 100];
      // Tháng 12/2026 giờ VN: [2026-11-30T17:00Z, 2026-12-31T17:00Z).
      const monthStart = Date.UTC(2026, 10, 30, 17);
      const monthEnd = Date.UTC(2026, 11, 31, 17);
      const paidAts = [
        new Date(monthStart - 1),
        new Date(monthStart),
        new Date(monthEnd - 1),
        new Date(monthEnd),
        ...Array.from(
          { length: 60 },
          () => new Date(monthStart + Math.floor(random() * (monthEnd - monthStart))),
        ),
      ];
      for (const paidAt of paidAts) {
        const creditedToId = pick(credited);
        await createOrder(prisma, {
          customerId: customer.id,
          createdById: creditedToId ?? admin.id,
          creditedToId,
          status: pick(statuses),
          commissionRate: pick(rates),
          amountDue: 1 + Math.floor(random() * 5_000_000),
          paidAt,
        });
      }

      // Tính lại bằng số nguyên chính xác (BigInt): thực thu × tỉ lệ tính bằng phần trăm của %.
      const completed = await prisma.order.findMany({
        where: {
          status: OrderStatus.COMPLETED,
          creditedToId: { not: null },
          paidAt: { gte: new Date(monthStart), lt: new Date(monthEnd) },
        },
        select: { creditedToId: true, amountReceived: true, commissionRate: true },
      });
      const expected = new Map<string, { orders: number; revenue: number; scaled: bigint }>();
      for (const item of completed) {
        const entry = expected.get(item.creditedToId!) ?? { orders: 0, revenue: 0, scaled: 0n };
        const rateCents = BigInt(Math.round(Number(item.commissionRate ?? 0) * 100));
        entry.orders += 1;
        entry.revenue += item.amountReceived!;
        entry.scaled += BigInt(item.amountReceived!) * rateCents;
        expected.set(item.creditedToId!, entry);
      }

      const body = await stats('admin', MONTH);
      expect(body.rows.map((row) => row.staffId).sort()).toEqual([...expected.keys()].sort());
      for (const row of body.rows) {
        const entry = expected.get(row.staffId)!;
        expect([row.orders, row.revenue, row.commission]).toEqual([
          entry.orders,
          entry.revenue,
          Number(entry.scaled / 10_000n),
        ]);
        expect(await revenueOf(row.staffId)).toEqual({ orders: row.orders, revenue: row.revenue });
      }
      expect(body.total).toEqual({
        orders: body.rows.reduce((sum, row) => sum + row.orders, 0),
        revenue: body.rows.reduce((sum, row) => sum + row.revenue, 0),
        commission: body.rows.reduce((sum, row) => sum + row.commission, 0),
      });
      // STAFF tự xem cũng ra đúng dòng của mình.
      for (const role of ['staffA', 'staffB'] as const) {
        const own = await stats(role, MONTH);
        expect(own.rows).toEqual(body.rows.filter((row) => row.staffId === actors[role].id));
      }
    });
  });
});
