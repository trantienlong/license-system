import { DASHBOARD_CARDS, type DashboardCards, type DashboardStats } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Customer,
  LoginResult,
  OrderStatus,
  OrderType,
  type Plan,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { DASHBOARD_NOW } from './support/dashboard-data';
import { FakeClock } from './support/fake-clock';
import {
  type CreateOrderInput,
  createCustomer,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, readXlsx } from './support/xlsx';

/*
 * Dashboard (Story 6.2 TCCN 2, 3, 8): số tính từ đơn hoàn tất theo người được tính doanh số, biểu đồ
 * và file Excel, trên PostgreSQL thật, e2e chạy với `TZ=UTC`. Đồng hồ giả bắt đầu lúc 10:00 ngày
 * 10/12/2026 giờ VN. Tách khỏi stats-dashboard.e2e-spec.ts vì khách của Đ2 được chuyển sang B (đổi
 * số khách của B ở TCCN 1). Thẻ và biểu đồ được cache 60 giây theo `CLOCK`.
 */

const URL = '/api/admin/stats/dashboard';

type Role = 'staffA' | 'staffB' | 'admin';

/** Các thẻ tính từ đơn hoàn tất. */
type RevenueCards = Pick<
  DashboardCards,
  'revenueToday' | 'revenueMonth' | 'revenuePrevMonth' | 'revenueMonthChange' | 'ordersMonth'
>;

function revenueCardsOf(cards: DashboardCards): RevenueCards {
  return {
    revenueToday: cards.revenueToday,
    revenueMonth: cards.revenueMonth,
    revenuePrevMonth: cards.revenuePrevMonth,
    revenueMonthChange: cards.revenueMonthChange,
    ordersMonth: cards.ordersMonth,
  };
}

/** TCCN 2: hôm nay / tháng / tháng trước / % / số đơn tháng. */
const A_CARDS: RevenueCards = {
  revenueToday: 500_000,
  revenueMonth: 900_000,
  revenuePrevMonth: 400_000,
  revenueMonthChange: 125,
  ordersMonth: 3,
};
const B_CARDS: RevenueCards = {
  revenueToday: 200_000,
  revenueMonth: 200_000,
  revenuePrevMonth: 0,
  revenueMonthChange: null,
  ordersMonth: 1,
};
const ADMIN_CARDS: RevenueCards = {
  revenueToday: 700_000,
  revenueMonth: 1_100_000,
  revenuePrevMonth: 400_000,
  revenueMonthChange: 175,
  ordersMonth: 4,
};

/** Giá trị của điểm `period`; điểm phải có. */
function valueAt(points: DashboardStats['revenueDays'], period: string): number {
  const point = points.find((item) => item.period === period);
  if (!point) {
    throw new Error(`Không có điểm ${period}`);
  }
  return point.value;
}

describe('GET /api/admin/stats/dashboard: revenue, charts, Excel (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let clock: FakeClock;
  let plan: Plan;
  let customerA: Customer;
  let customerB: Customer;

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

  /** Đơn hoàn tất (mặc định `RENEWAL`) có người được tính doanh số và `paidAt` đặt rõ. */
  const completed = (input: CreateOrderInput & { paidAt: Date }) =>
    createOrder(prisma, { type: OrderType.RENEWAL, ...input });

  /** Lượt đăng nhập của `customerId` (null: không gắn khách) lúc `createdAt`. */
  const login = (
    customerId: string | null,
    createdAt: string,
    result: LoginResult = LoginResult.SUCCESS,
  ) =>
    prisma.loginEvent.create({
      data: { customerId, usernameAttempted: 'khach', result, createdAt: new Date(createdAt) },
    });

  beforeAll(async () => {
    clock = new FakeClock(DASHBOARD_NOW);
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });
    const { staffA, staffB, admin } = actors;
    plan = await createPlan(prisma, { name: '1 tháng', price: 400_000 });
    customerA = await createCustomer(prisma, { ownerId: staffA.id, code: 'KA' });
    customerB = await createCustomer(prisma, { ownerId: staffB.id, code: 'KB' });
    const customerD2 = await createCustomer(prisma, { ownerId: staffA.id, code: 'KD2' });
    const deletedOfA = await createCustomer(prisma, {
      ownerId: staffA.id,
      code: 'KX',
      deletedAt: new Date('2026-12-01T03:00:00.000Z'),
    });
    // Đ1: 500.000, A, trả 09:00 hôm nay giờ VN, gói "1 tháng".
    await completed({
      customerId: customerA.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      planId: plan.id,
      amountDue: 500_000,
      paidAt: new Date('2026-12-10T02:00:00.000Z'),
    });
    // Đ2: 300.000, A, trả 05/12; khách của đơn sau đó được chuyển sang B.
    await completed({
      customerId: customerD2.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 300_000,
      paidAt: new Date('2026-12-05T03:00:00.000Z'),
    });
    // Đ3: 200.000, B, trả hôm nay (08:00 VN), gói "1 tháng".
    await completed({
      customerId: customerB.id,
      createdById: staffB.id,
      creditedToId: staffB.id,
      planId: plan.id,
      amountDue: 200_000,
      paidAt: new Date('2026-12-10T01:00:00.000Z'),
    });
    // Đ4: 400.000, A, trả 23:30 ngày 30/11 giờ VN (16:30Z): tháng trước.
    await completed({
      customerId: customerA.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 400_000,
      paidAt: new Date('2026-11-30T16:30:00.000Z'),
    });
    // Đ5: 100.000, A, trả 00:30 ngày 01/12 giờ VN (17:30Z ngày 30/11): tháng này.
    await completed({
      customerId: customerA.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      amountDue: 100_000,
      paidAt: new Date('2026-11-30T17:30:00.000Z'),
    });
    // Đ6: 1.000.000, A, trả hôm nay rồi bị void: không tính ở đâu.
    await completed({
      customerId: customerA.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      status: OrderStatus.VOIDED,
      amountDue: 1_000_000,
      amountReceived: 1_000_000,
      paidAt: new Date('2026-12-10T01:30:00.000Z'),
      voidedById: admin.id,
      voidedAt: new Date('2026-12-10T02:30:00.000Z'),
      voidReason: 'Nhầm',
    });
    // Đ7 (TCCN 3): 400.000, NEW, A, gói "1 tháng", trả 15/10/2026.
    await completed({
      customerId: customerA.id,
      createdById: staffA.id,
      creditedToId: staffA.id,
      type: OrderType.NEW,
      planId: plan.id,
      amountDue: 400_000,
      paidAt: new Date('2026-10-15T03:00:00.000Z'),
    });
    await actors
      .asAdmin()
      .post('/api/admin/customers/transfer-owner')
      .send({ customerIds: [customerD2.id], toStaffId: staffB.id })
      .expect(200)
      .expect({ transferred: 1 });
    // Lượt đăng nhập (TCCN 3). Khách của A: 3 lượt thành công ngày 08/12 giờ VN (lượt cuối 23:30
    // VN), 1 lượt thất bại ngày 09/12. Khách của B: 2 lượt thành công ngày 09/12 giờ VN (lượt đầu
    // 00:30 VN, vẫn là 08/12 theo UTC).
    await login(customerA.id, '2026-12-08T02:00:00.000Z');
    await login(customerA.id, '2026-12-08T10:00:00.000Z');
    await login(customerA.id, '2026-12-08T16:30:00.000Z');
    await login(customerA.id, '2026-12-09T03:00:00.000Z', LoginResult.FAILED);
    await login(customerB.id, '2026-12-08T17:30:00.000Z');
    await login(customerB.id, '2026-12-09T05:00:00.000Z');
    // Không tính: lượt không gắn khách, lượt của khách đã xóa mềm.
    await login(null, '2026-12-09T04:00:00.000Z');
    await login(deletedOfA.id, '2026-12-09T04:00:00.000Z');
  });

  afterAll(async () => {
    await app.close();
  });

  it('credits revenue and orders to the credited staff (TCCN 2)', async () => {
    const a = await dashboard('staffA');
    const b = await dashboard('staffB');
    const admin = await dashboard('admin');
    const adminA = await dashboard('admin', `staffId=${actors.staffA.id}`);

    expect(revenueCardsOf(a.cards)).toEqual(A_CARDS);
    expect(revenueCardsOf(b.cards)).toEqual(B_CARDS);
    expect(revenueCardsOf(admin.cards)).toEqual(ADMIN_CARDS);
    expect(revenueCardsOf(adminA.cards)).toEqual(A_CARDS);
    // Đ2 vẫn tính cho A (người được tính), không cho B (người phụ trách mới).
    expect(valueAt(a.revenueDays, '2026-12-05')).toBe(300_000);
    expect(valueAt(b.revenueDays, '2026-12-05')).toBe(0);
  });

  it('gives ADMIN the top staff of this month and STAFF no topStaff key (TCCN 2)', async () => {
    const admin = await dashboard('admin');
    expect(admin.topStaff).toEqual([
      {
        staffId: actors.staffA.id,
        fullName: actors.staffA.fullName,
        deleted: false,
        orders: 3,
        revenue: 900_000,
      },
      {
        staffId: actors.staffB.id,
        fullName: actors.staffB.fullName,
        deleted: false,
        orders: 1,
        revenue: 200_000,
      },
    ]);
    const adminA = await dashboard('admin', `staffId=${actors.staffA.id}`);
    expect(adminA.topStaff?.map((row) => row.staffId)).toEqual([actors.staffA.id]);
    for (const role of ['staffA', 'staffB'] as const) {
      const res = await clientOf(role).get(URL).expect(200);
      expect(Object.keys(res.body as object)).not.toContain('topStaff');
    }
  });

  it('answers 30 days, 12 months, new customers, logins and the plan share (TCCN 3)', async () => {
    const a = await dashboard('staffA');
    const admin = await dashboard('admin');

    for (const stats of [a, admin]) {
      expect(stats.revenueDays).toHaveLength(30);
      expect(stats.revenueDays[0]?.period).toBe('2026-11-11');
      expect(stats.revenueDays.at(-1)?.period).toBe('2026-12-10');
      expect(stats.loginDays).toHaveLength(30);
      expect(stats.loginDays.map((point) => point.period)).toEqual(
        stats.revenueDays.map((point) => point.period),
      );
      expect(stats.revenueMonths).toHaveLength(12);
      expect(stats.revenueMonths[0]?.period).toBe('2026-01');
      expect(stats.revenueMonths.at(-1)?.period).toBe('2026-12');
      expect(stats.newCustomerMonths.map((point) => point.period)).toEqual(
        stats.revenueMonths.map((point) => point.period),
      );
    }

    // Của A: mọi điểm tiền theo `creditedToId`, ngày / tháng không có dữ liệu là 0.
    expect(a.revenueDays.filter((point) => point.value > 0)).toEqual([
      { period: '2026-11-30', value: 400_000 },
      { period: '2026-12-01', value: 100_000 },
      { period: '2026-12-05', value: 300_000 },
      { period: '2026-12-10', value: 500_000 },
    ]);
    expect(a.revenueMonths.filter((point) => point.value > 0)).toEqual([
      { period: '2026-10', value: 400_000 },
      { period: '2026-11', value: 400_000 },
      { period: '2026-12', value: 900_000 },
    ]);
    expect(a.newCustomerMonths.filter((point) => point.value > 0)).toEqual([
      { period: '2026-10', value: 1 },
    ]);
    expect(valueAt(a.loginDays, '2026-12-08')).toBe(3);
    expect(valueAt(a.loginDays, '2026-12-09')).toBe(0);
    expect(a.loginDays.reduce((sum, point) => sum + point.value, 0)).toBe(3);
    expect(a.planShare).toEqual([
      { planId: plan.id, planName: '1 tháng', revenue: 500_000 },
      { planId: null, planName: null, revenue: 400_000 },
    ]);

    // Của ADMIN: lượt không gắn khách, lượt của khách đã xóa mềm và lượt thất bại không tính.
    expect(valueAt(admin.loginDays, '2026-12-08')).toBe(3);
    expect(valueAt(admin.loginDays, '2026-12-09')).toBe(2);
    expect(admin.loginDays.reduce((sum, point) => sum + point.value, 0)).toBe(5);
    expect(valueAt(admin.revenueDays, '2026-12-10')).toBe(700_000);
    expect(admin.planShare).toEqual([
      { planId: plan.id, planName: '1 tháng', revenue: 700_000 },
      { planId: null, planName: null, revenue: 400_000 },
    ]);

    // Của B: chỉ lượt của khách B phụ trách.
    const b = await dashboard('staffB');
    expect(valueAt(b.loginDays, '2026-12-09')).toBe(2);
    expect(b.loginDays.reduce((sum, point) => sum + point.value, 0)).toBe(2);
  });

  it('exports the 10 cards as dashboard_<VN day>.xlsx, equal to the JSON (TCCN 8)', async () => {
    const cases = [
      { role: 'staffA' as const, query: '' },
      { role: 'admin' as const, query: `staffId=${actors.staffA.id}&` },
    ];
    for (const { role, query } of cases) {
      const json = await dashboard(role, query);
      const res = await asBuffer(clientOf(role).get(`${URL}?${query}format=xlsx`));

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(XLSX_TYPE);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="dashboard_2026-12-10.xlsx"',
      );
      const sheet = await readXlsx(res.body);
      expect(sheet.name).toBe('Dashboard');
      expect(sheet.headers).toEqual(['Chỉ số', 'Giá trị']);
      expect(sheet.rows).toEqual(DASHBOARD_CARDS.map((card) => [card.label, json.cards[card.key]]));
      expect(sheet.rows.map((row) => row[0])).toEqual([
        'Tổng khách',
        'Đang hoạt động',
        'Dùng thử',
        'Sắp hết hạn',
        'Đã hết hạn',
        'Chờ thanh toán',
        'Đang online',
        'Doanh thu hôm nay',
        'Doanh thu tháng',
        'Số đơn tháng',
      ]);
      expect(sheet.rows.slice(7).map((row) => row[1])).toEqual([500_000, 900_000, 3]);
      for (let row = 2; row <= 11; row += 1) {
        expect(sheet.worksheet.getCell(row, 2).numFmt).toBe('#,##0');
      }
    }
  });

  it('keeps a soft-deleted credited staff in the ADMIN top 5, marked deleted (checked last)', async () => {
    const gone = await createAdminUser(prisma, {
      username: 'dashboard.gone',
      fullName: 'Nhân viên đã nghỉ',
      deletedAt: new Date('2026-12-09T03:00:00.000Z'),
    });
    // Khách đã xóa mềm: đơn hoàn tất của khách đó vẫn tính doanh thu (như Story 6.3).
    const deletedCustomer = await createCustomer(prisma, {
      ownerId: actors.staffA.id,
      deletedAt: new Date('2026-12-09T03:00:00.000Z'),
    });
    await completed({
      customerId: deletedCustomer.id,
      createdById: gone.id,
      creditedToId: gone.id,
      amountDue: 250_000,
      paidAt: new Date('2026-12-03T03:00:00.000Z'),
    });
    const cached = await dashboard('admin');
    expect(cached.topStaff?.map((row) => row.staffId)).not.toContain(gone.id);

    clock.advance(60_000);
    const admin = await dashboard('admin');
    expect(admin.topStaff).toEqual([
      expect.objectContaining({ staffId: actors.staffA.id, revenue: 900_000 }),
      {
        staffId: gone.id,
        fullName: 'Nhân viên đã nghỉ',
        deleted: true,
        orders: 1,
        revenue: 250_000,
      },
      expect.objectContaining({ staffId: actors.staffB.id, revenue: 200_000 }),
    ]);
    expect(admin.cards.revenueMonth).toBe(1_350_000);
  });
});
