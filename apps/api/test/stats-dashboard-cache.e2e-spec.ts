import {
  type CustomerList,
  type DashboardCards,
  type DashboardStats,
  type RevenueStats,
  revenueChange,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { OrderType } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import {
  DASHBOARD_NOW,
  type DashboardCustomers,
  TCCN1_CARDS,
  cardsFromCounts,
  createDashboardCustomers,
} from './support/dashboard-data';
import { FakeClock } from './support/fake-clock';
import { type CreateOrderInput, createOrder } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Cache của Dashboard (Story 6.2 TCCN 5, kiểm tra thêm của risk high): `GET /api/admin/stats/dashboard`
 * cache 60 giây theo người gọi (`STAFF:{id}`, `ADMIN:{staffId|all}`) mà không lộ số giữa nhân viên.
 * PostgreSQL thật, e2e chạy với `TZ=UTC`, đồng hồ giả bắt đầu lúc 10:00 ngày 10/12/2026 giờ VN. Mỗi
 * lượt Dashboard được so từng thẻ với `GET /customers` (counts) và `GET /stats/revenue` (hôm nay,
 * tháng này, tháng trước) của chính người đó (của B khi ADMIN lọc B), hai API này không cache.
 */

const URL = '/api/admin/stats/dashboard';
const CUSTOMERS_URL = '/api/admin/customers';
const REVENUE_URL = '/api/admin/stats/revenue';

type Role = 'staffA' | 'staffB' | 'admin';

describe('GET /api/admin/stats/dashboard: cache per caller (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let clock: FakeClock;
  let customers: DashboardCustomers;

  const clientOf = (role: Role): ScopeClient =>
    role === 'admin' ? actors.asAdmin() : actors.asStaff(actors[role]);

  const dashboard = async (role: Role, query = ''): Promise<DashboardStats> => {
    const res = await clientOf(role).get(`${URL}?${query}`);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as DashboardStats;
  };

  const revenueTotal = async (role: Role, from: string, to: string) => {
    const res = await clientOf(role).get(`${REVENUE_URL}?from=${from}&to=${to}`).expect(200);
    return (res.body as RevenueStats).total;
  };

  /**
   * Thẻ mà `role` phải nhận, đọc từ các API không cache của chính người đó: `counts` của
   * `GET /customers`, thực thu và số đơn của `GET /stats/revenue`. "Đang online" theo dữ liệu TCCN 1.
   */
  const expectedCards = async (role: Role): Promise<DashboardCards> => {
    const res = await clientOf(role).get(CUSTOMERS_URL).expect(200);
    const today = await revenueTotal(role, '2026-12-10', '2026-12-10');
    const month = await revenueTotal(role, '2026-12-01', '2026-12-31');
    const prev = await revenueTotal(role, '2026-11-01', '2026-11-30');
    return {
      ...cardsFromCounts((res.body as CustomerList).counts),
      online: TCCN1_CARDS[role].online,
      revenueToday: today.revenue,
      revenueMonth: month.revenue,
      revenuePrevMonth: prev.revenue,
      revenueMonthChange: revenueChange(month.revenue, prev.revenue),
      ordersMonth: month.orders,
    };
  };

  const completed = (input: CreateOrderInput & { paidAt: Date }) =>
    createOrder(prisma, { type: OrderType.RENEWAL, ...input });

  beforeAll(async () => {
    clock = new FakeClock(DASHBOARD_NOW);
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });
    customers = await createDashboardCustomers(prisma, actors);
    const { staffA, staffB } = actors;
    // A: 500.000 hôm nay, 300.000 ngày 05/12, 400.000 ngày 20/11 (tháng trước).
    await completed({
      customerId: customers.k1.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 500_000,
      paidAt: new Date('2026-12-10T02:00:00.000Z'),
    });
    await completed({
      customerId: customers.k3.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 300_000,
      paidAt: new Date('2026-12-05T03:00:00.000Z'),
    });
    await completed({
      customerId: customers.k4.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 400_000,
      paidAt: new Date('2026-11-20T03:00:00.000Z'),
    });
    // B: 200.000 hôm nay, 150.000 ngày 20/11.
    await completed({
      customerId: customers.k7.id,
      createdById: staffB.id,
      creditedToId: staffB.id,
      amountDue: 200_000,
      paidAt: new Date('2026-12-10T01:00:00.000Z'),
    });
    await completed({
      customerId: customers.k8.id,
      createdById: staffB.id,
      creditedToId: staffB.id,
      amountDue: 150_000,
      paidAt: new Date('2026-11-20T04:00:00.000Z'),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('never serves the numbers of the previous caller: A → B → ADMIN → ADMIN staffId=B → B → A within 60 s', async () => {
    const { staffB } = actors;
    const steps: { role: Role; query: string; as: Role }[] = [
      { role: 'staffA', query: '', as: 'staffA' },
      { role: 'staffB', query: '', as: 'staffB' },
      { role: 'admin', query: '', as: 'admin' },
      { role: 'admin', query: `staffId=${staffB.id}`, as: 'staffB' },
      { role: 'staffB', query: '', as: 'staffB' },
      { role: 'staffA', query: '', as: 'staffA' },
    ];
    const seen: DashboardCards[] = [];
    for (const step of steps) {
      const stats = await dashboard(step.role, step.query);
      expect(stats.cards).toEqual(await expectedCards(step.as));
      seen.push(stats.cards);
    }
    // Số của A và B thật sự khác nhau, nên lượt nào nhận nhầm số của người trước thì đỏ.
    expect(seen[0]).not.toEqual(seen[1]);
    expect(seen[1]).not.toEqual(seen[2]);
    expect(seen[0]).toMatchObject({ revenueToday: 500_000, revenueMonth: 800_000 });
    expect(seen[1]).toMatchObject({ revenueToday: 200_000, revenueMonth: 200_000 });
    expect(seen[2]).toMatchObject({ revenueToday: 700_000, revenueMonth: 1_000_000 });
  });

  describe('TCCN 5', () => {
    let firstA: DashboardStats;
    let bAfterA: DashboardStats;

    beforeAll(() => {
      // Cửa sổ cache mới cho cả nhóm.
      clock.advance(61_000);
    });

    it('gives B its own numbers right after A, and ADMIN the numbers of everyone, A, B', async () => {
      const { staffA, staffB } = actors;
      firstA = await dashboard('staffA');
      bAfterA = await dashboard('staffB');
      expect(firstA.cards).toEqual(await expectedCards('staffA'));
      expect(bAfterA.cards).toEqual(await expectedCards('staffB'));
      expect(bAfterA.cards).not.toEqual(firstA.cards);
      expect(bAfterA.expiringSoon).toEqual([]);
      expect(firstA.expiringSoon.map((item) => item.code)).toEqual(['K2', 'K3']);
      expect('topStaff' in bAfterA).toBe(false);

      const all = await dashboard('admin');
      expect(all.cards).toEqual(await expectedCards('admin'));
      const onlyA = await dashboard('admin', `staffId=${staffA.id}`);
      expect(onlyA.cards).toEqual(await expectedCards('staffA'));
      const onlyB = await dashboard('admin', `staffId=${staffB.id}`);
      expect(onlyB.cards).toEqual(await expectedCards('staffB'));
      expect(onlyB.topStaff?.map((row) => row.staffId)).toEqual([staffB.id]);
      expect(all.topStaff?.map((row) => row.staffId)).toEqual([staffA.id, staffB.id]);
    });

    it('serves A from cache after 30 s and recomputes after 61 s (CLOCK)', async () => {
      await completed({
        customerId: customers.k1.id,
        createdById: actors.staffA.id,
        creditedToId: actors.staffA.id,
        amountDue: 50_000,
        paidAt: clock.now(),
      });

      clock.advance(30_000);
      const cached = await dashboard('staffA');
      expect(cached.cards.revenueToday).toBe(500_000);
      expect(cached.cards).toEqual(firstA.cards);

      clock.advance(31_000);
      const fresh = await dashboard('staffA');
      expect(fresh.cards.revenueToday).toBe(550_000);
      expect(fresh.cards).toEqual(await expectedCards('staffA'));
      expect(fresh.revenueDays.at(-1)).toEqual({ period: '2026-12-10', value: 550_000 });

      // Nội dung lượt "B ngay sau A" là số của B: tính lại sau hạn cache vẫn y hệt.
      expect(await dashboard('staffB')).toEqual(bAfterA);
    });
  });
});
