import {
  type CustomerList,
  type DashboardStats,
  ERROR_MESSAGES,
  type OrderItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { type Customer, type Order, OrderStatus, type Plan } from '../src/generated/prisma/client';
import { DASHBOARD_CACHE_TTL_MS } from '../src/modules/stats/dashboard-cache';
import { PrismaService } from '../src/prisma/prisma.service';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import {
  DASHBOARD_NOW,
  type DashboardCustomers,
  TCCN1_CARDS,
  cardsFromCounts,
  createDashboardCustomers,
  customerCardsOf,
  endOfVnDay,
} from './support/dashboard-data';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createOrder, createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Dashboard (Story 6.2 TCCN 1, 4): `GET /api/admin/stats/dashboard` trên PostgreSQL thật, e2e chạy
 * với `TZ=UTC`. Đồng hồ giả bắt đầu lúc 10:00 ngày 10/12/2026 giờ VN, `warnDays` = 2. Thẻ và biểu đồ
 * được cache 60 giây theo `CLOCK`: bước nào thêm dữ liệu rồi cần số mới thì tua đồng hồ qua hạn cache.
 */

const URL = '/api/admin/stats/dashboard';
const CUSTOMERS_URL = '/api/admin/customers';
const ORDERS_URL = '/api/admin/orders';
const PAYMENT = { amountReceived: 100_000, paymentMethod: 'BANK_TRANSFER' } as const;
const HOUR_MS = 60 * 60 * 1000;

type Role = 'staffA' | 'staffB' | 'admin';

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(body: unknown): string[] {
  const error = (
    body as { error: { code: string; message: string; details: { fields: { field: string }[] } } }
  ).error;
  expect(error.code).toBe('VALIDATION_ERROR');
  expect(error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  return error.details.fields.map(({ field }) => field);
}

describe('GET /api/admin/stats/dashboard (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let clock: FakeClock;
  let customers: DashboardCustomers;
  /** Đơn chờ của khách đã xóa mềm KX: không bao giờ ở danh sách. */
  let deletedPending: Order;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  /** JSON của `GET /stats/dashboard?<query>` bằng `role`, phải 200. */
  const dashboard = async (role: Role, query = ''): Promise<DashboardStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as DashboardStats;
  };

  /** `counts` của `GET /customers` do `role` gọi. */
  const counts = async (role: Role) => {
    const res = await clientOf(role).get(CUSTOMERS_URL).expect(200);
    return cardsFromCounts((res.body as CustomerList).counts);
  };

  beforeAll(async () => {
    clock = new FakeClock(DASHBOARD_NOW);
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });
    customers = await createDashboardCustomers(prisma, actors);
    deletedPending = await createOrder(prisma, {
      customerId: customers.kx.id,
      createdById: actors.staffA.id,
      status: OrderStatus.PENDING,
      createdAt: new Date(DASHBOARD_NOW.getTime() - 72 * HOUR_MS),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('TCCN 1: customer cards match the customer list', () => {
    it('gives A, B and ADMIN the cards of their scope, equal to GET /customers counts', async () => {
      for (const role of ['staffA', 'staffB', 'admin'] as const) {
        const stats = await dashboard(role);
        expect(customerCardsOf(stats.cards)).toEqual(TCCN1_CARDS[role]);
        // Sáu thẻ đầu bằng `counts` của chính người gọi.
        expect(customerCardsOf(stats.cards)).toEqual({
          ...(await counts(role)),
          online: TCCN1_CARDS[role].online,
        });
      }
    });

    it('gives ADMIN with staffId=<A> the numbers of A, and A with staffId=<B> still those of A', async () => {
      const { staffA, staffB } = actors;
      const adminA = await dashboard('admin', `staffId=${staffA.id}`);
      expect(customerCardsOf(adminA.cards)).toEqual(TCCN1_CARDS.staffA);
      const aWithB = await dashboard('staffA', `staffId=${staffB.id}`);
      expect(customerCardsOf(aWithB.cards)).toEqual(TCCN1_CARDS.staffA);
      expect(aWithB).toEqual(await dashboard('staffA'));
      expect(adminA.expiringSoon.map((item) => item.code)).toEqual(['K2', 'K3']);
    });

    it('treats an upper-case staffId as the same staff (same cache key)', async () => {
      const lower = await dashboard('admin', `staffId=${actors.staffA.id}`);
      expect(customerCardsOf(lower.cards)).toEqual(TCCN1_CARDS.staffA);
      // Thêm một khách của A (đồng hồ đứng yên): chỉ lượt trúng cache mới còn số cũ.
      const extra = await createCustomer(prisma, {
        ownerId: actors.staffA.id,
        code: 'KC',
        expiresAt: endOfVnDay('2027-01-09'),
      });
      try {
        const upper = await dashboard('admin', `staffId=${actors.staffA.id.toUpperCase()}`);
        expect(upper.cards).toEqual(lower.cards);
        expect(customerCardsOf(upper.cards)).toEqual(TCCN1_CARDS.staffA);
      } finally {
        // Bỏ khách thêm và qua hạn cache: các test sau thấy đúng số của TCCN 1.
        await prisma.customer.delete({ where: { id: extra.id } });
        clock.advance(DASHBOARD_CACHE_TTL_MS);
      }
    });

    it('answers zeros and empty lists for a staffId of nobody', async () => {
      const stats = await dashboard('admin', 'staffId=9d0e0000-0000-4000-8000-00000000dead');
      expect(stats.cards).toEqual({
        totalCustomers: 0,
        active: 0,
        trial: 0,
        expiringSoon: 0,
        expired: 0,
        pendingPayment: 0,
        online: 0,
        revenueToday: 0,
        revenueMonth: 0,
        revenuePrevMonth: 0,
        revenueMonthChange: null,
        ordersMonth: 0,
      });
      for (const points of [
        stats.revenueDays,
        stats.revenueMonths,
        stats.newCustomerMonths,
        stats.loginDays,
      ]) {
        expect(points.every((point) => point.value === 0)).toBe(true);
      }
      expect(stats.planShare).toEqual([]);
      expect(stats.topStaff).toEqual([]);
      expect(stats.expiringSoon).toEqual([]);
      expect(stats.pendingOrders).toEqual([]);
    });

    it('leaves the soft-deleted customer of A (expiring, online, pending order) out of everything', async () => {
      for (const role of ['staffA', 'admin'] as const) {
        const stats = await dashboard(role);
        expect(customerCardsOf(stats.cards)).toEqual(TCCN1_CARDS[role]);
        expect(stats.expiringSoon.map((item) => item.id)).not.toContain(customers.kx.id);
        expect(stats.pendingOrders.map((order) => order.id)).not.toContain(deletedPending.id);
        expect(stats.pendingOrders).toEqual([]);
      }
    });

    it('rejects a staffId that is not a UUID and a format other than xlsx (400)', async () => {
      const bad = await actors.asAdmin().get(`${URL}?staffId=abc`).expect(400);
      expect(errorFields(bad.body)).toEqual(['staffId']);
      const csv = await actors.asStaff(actors.staffA).get(`${URL}?format=csv`).expect(400);
      expect(errorFields(csv.body)).toEqual(['format']);
    });

    it('requires a signed-in user (401)', async () => {
      await request(app.getHttpServer())
        .get(URL)
        .expect(401)
        .expect({
          error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
        });
    });
  });

  describe('TCCN 4: quick lists', () => {
    let plan: Plan;
    /** Khách sắp hết hạn của A theo hạn tăng dần (E01 … E10, rồi K2, K3). */
    let expiringA: string[];
    /** Đơn chờ của A theo thời điểm tạo tăng dần (P01 … P11). */
    let pendingA: Order[];
    let pendingCustomers: Customer[];
    let expiringOfB: Customer;
    let pendingOfB: Order;

    beforeAll(async () => {
      // Qua hạn cache của TCCN 1: các lượt sau đọc số mới.
      clock.advance(61_000);
      const now = clock.now();
      const { staffA, staffB } = actors;
      plan = await createPlan(prisma, { name: 'Gói 1 tháng', price: 100_000 });
      // E01 … E10: hết hạn hôm nay, sau now 1 … 10 giờ (trước K2, K3).
      const expiring = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          createCustomer(prisma, {
            ownerId: staffA.id,
            code: `E${String(i + 1).padStart(2, '0')}`,
            expiresAt: new Date(now.getTime() + (i + 1) * HOUR_MS),
          }),
        ),
      );
      expiringA = [...expiring.map((item) => item.code), 'K2', 'K3'];
      // Của B: hết hạn sớm nhất (30 phút nữa), không bao giờ ở danh sách của A.
      expiringOfB = await createCustomer(prisma, {
        ownerId: staffB.id,
        code: 'EB',
        expiresAt: new Date(now.getTime() + HOUR_MS / 2),
      });
      // P01 … P11: khách chờ thanh toán của A, mỗi khách một đơn chờ, tạo cách nhau 1 giờ.
      pendingCustomers = await Promise.all(
        Array.from({ length: 11 }, (_, i) =>
          createCustomer(prisma, {
            ownerId: staffA.id,
            code: `P${String(i + 1).padStart(2, '0')}`,
          }),
        ),
      );
      pendingA = [];
      for (const [i, customer] of pendingCustomers.entries()) {
        pendingA.push(
          await createOrder(prisma, {
            customerId: customer.id,
            createdById: staffA.id,
            status: OrderStatus.PENDING,
            createdAt: new Date(now.getTime() - (24 - i) * HOUR_MS),
          }),
        );
      }
      // Của B: đơn chờ tạo sớm nhất (2 ngày trước).
      const customerOfB = await createCustomer(prisma, { ownerId: staffB.id, code: 'PB' });
      pendingOfB = await createOrder(prisma, {
        customerId: customerOfB.id,
        createdById: staffB.id,
        status: OrderStatus.PENDING,
        createdAt: new Date(now.getTime() - 48 * HOUR_MS),
      });
    });

    it('gives A 10 expiring customers (nearest expiry first) and 10 pending orders (oldest first), only of A', async () => {
      const stats = await dashboard('staffA');
      expect(stats.cards.expiringSoon).toBe(12);
      expect(stats.expiringSoon.map((item) => item.code)).toEqual(expiringA.slice(0, 10));
      expect(stats.pendingOrders.map((order) => order.id)).toEqual(
        pendingA.slice(0, 10).map((order) => order.id),
      );
      const first = stats.pendingOrders[0]!;
      expect(first).toEqual({
        id: pendingA[0]!.id,
        transferCode: pendingA[0]!.transferCode,
        customer: {
          id: pendingCustomers[0]!.id,
          code: 'P01',
          fullName: pendingCustomers[0]!.fullName,
        },
        planName: null,
        durationValue: 1,
        durationUnit: 'MONTH',
        amountDue: pendingA[0]!.amountDue,
        createdAt: pendingA[0]!.createdAt.toISOString(),
      });
      // Dòng "Sắp hết hạn" như danh sách khách của STAFF (không có `owner`).
      expect(stats.expiringSoon[0]).not.toHaveProperty('owner');
    });

    it('gives B their own expiring customer and pending order only', async () => {
      const stats = await dashboard('staffB');
      expect(stats.expiringSoon.map((item) => item.id)).toEqual([expiringOfB.id]);
      expect(stats.pendingOrders.map((order) => order.id)).toEqual([pendingOfB.id]);
    });

    it('gives ADMIN everyone, and staffId=<A> the lists of A', async () => {
      const all = await dashboard('admin');
      expect(all.expiringSoon.map((item) => item.code)).toEqual(['EB', ...expiringA.slice(0, 9)]);
      expect(all.pendingOrders.map((order) => order.id)).toEqual([
        pendingOfB.id,
        ...pendingA.slice(0, 9).map((order) => order.id),
      ]);
      const onlyA = await dashboard('admin', `staffId=${actors.staffA.id}`);
      expect(onlyA.expiringSoon.map((item) => item.code)).toEqual(expiringA.slice(0, 10));
      expect(onlyA.pendingOrders.map((order) => order.id)).toEqual(
        pendingA.slice(0, 10).map((order) => order.id),
      );
      expect(onlyA.expiringSoon[0]?.owner).toEqual({
        id: actors.staffA.id,
        fullName: actors.staffA.fullName,
      });
    });

    it('drops the confirmed order and the renewed customer at once, while the cards stay cached (TCCN 4)', async () => {
      const before = await dashboard('staffA');
      const asA = actors.asStaff(actors.staffA);

      const confirmed = await asA.post(`${ORDERS_URL}/${pendingA[0]!.id}/confirm`).send(PAYMENT);
      expect({ status: confirmed.status, body: confirmed.body as unknown }).toEqual({
        status: 200,
        body: expect.objectContaining({ id: pendingA[0]!.id, status: 'COMPLETED' }),
      });
      const renewedCustomer = before.expiringSoon[0]!;
      const renewed = await asA
        .post(`${ORDERS_URL}?confirm=true`)
        .send({ customerId: renewedCustomer.id, planId: plan.id, payment: PAYMENT });
      expect({ status: renewed.status, body: renewed.body as unknown }).toEqual({
        status: 201,
        body: expect.objectContaining({ customerId: renewedCustomer.id, status: 'COMPLETED' }),
      });

      const after = await dashboard('staffA');
      // Thẻ còn trong cache (cùng thời điểm), hai danh sách đã đọc mới.
      expect(after.cards).toEqual(before.cards);
      expect(after.expiringSoon.map((item) => item.code)).toEqual(expiringA.slice(1, 11));
      expect(after.expiringSoon.map((item) => item.id)).not.toContain(renewedCustomer.id);
      const pendingIds = after.pendingOrders.map((order) => order.id);
      expect(pendingIds).not.toContain(pendingA[0]!.id);
      expect(pendingIds).not.toContain((renewed.body as OrderItem).id);
      expect(pendingIds).toEqual(pendingA.slice(1, 11).map((order) => order.id));
    });
  });
});
