import {
  type CommissionQuery,
  type CommissionRow,
  type CommissionStats,
  CustomerStatusFilter,
  type CustomerListItem,
  type ExpiringList,
  type RevenueQuery,
} from '@license-system/shared';
import type { Response } from 'express';
import { exportStub } from '../../../test/support/export-stub';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { customerStatusWhere } from '../customers/customer-status';
import type { SettingsService } from '../settings/settings.service';
import type { CommissionService } from './commission.service';
import { DashboardCache } from './dashboard-cache';
import {
  type DashboardLoginRawRow,
  DashboardService,
  buildTopStaff,
  dashboardRanges,
} from './dashboard.service';
import type { ExpiryService } from './expiry.service';
import { type RevenueRawRow, type RevenueService, buildRevenueStats } from './revenue.service';

/*
 * Dashboard (Story 6.2). Chạy cả với `TZ=UTC` (`pnpm test`) và `TZ=Asia/Ho_Chi_Minh` (`test:vn-tz`):
 * mốc ngày VN không phụ thuộc múi giờ của máy. Prisma và các service thống kê được giả; doanh thu
 * dựng bằng `buildRevenueStats` thật từ dòng SQL giả.
 */

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000b', role: 'STAFF' };
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
/** 10:00 ngày 10/12/2026 giờ VN. */
const NOW = new Date('2026-12-10T03:00:00.000Z');
/** 00:30 ngày 01/01/2027 giờ VN (vẫn là 31/12/2026 theo UTC). */
const NEW_YEAR = new Date('2026-12-31T17:30:00.000Z');
const WARN_DAYS = 2;
const RES = { fake: 'response' } as unknown as Response;
const PLAN_ID = '7a2d0000-0000-4000-8000-000000000101';

/** Một nhóm (kỳ, gói) của SQL doanh thu; số không nêu là 0. */
function raw(bucket: string, overrides: Partial<RevenueRawRow> = {}): RevenueRawRow {
  return {
    bucket,
    planId: null,
    planName: null,
    orders: 0,
    newCustomers: 0,
    renewals: 0,
    listTotal: 0,
    discount: 0,
    revenue: 0,
    ...overrides,
  };
}

/** Dữ liệu TCCN 2, 3 của story với A: Đ1 hôm nay, Đ4 tháng 11, Đ5 01/12, Đ7 (NEW) tháng 10. */
const DAY_RAW: RevenueRawRow[] = [
  raw('2026-12-01', { orders: 1, renewals: 1, revenue: 100_000 }),
  raw('2026-12-05', { orders: 1, renewals: 1, revenue: 300_000 }),
  raw('2026-12-10', { orders: 1, renewals: 1, revenue: 500_000 }),
];
const MONTH_RAW: RevenueRawRow[] = [
  raw('2026-10-01', {
    planId: PLAN_ID,
    planName: '1 tháng',
    orders: 1,
    newCustomers: 1,
    revenue: 400_000,
  }),
  raw('2026-11-01', { orders: 1, renewals: 1, revenue: 400_000 }),
  raw('2026-12-01', { planId: PLAN_ID, planName: '1 tháng', orders: 2, revenue: 600_000 }),
  raw('2026-12-01', { orders: 1, renewals: 1, revenue: 300_000 }),
];

function commissionRow(fullName: string, revenue: number, n: number): CommissionRow {
  return {
    staffId: `6f1c0000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
    fullName,
    deleted: false,
    orders: 1,
    revenue,
    rates: [0],
    commission: 0,
  };
}

/** Số đếm theo thứ tự gọi trong transaction: tổng, 5 trạng thái, online (số của A ở TCCN 1). */
const COUNTS = [6, 1, 1, 2, 1, 1, 1];

const EXPIRING_ITEM = { id: 'c1', code: 'K3' } as unknown as CustomerListItem;

const ORDER_ROW = {
  id: 'o1',
  transferCode: 'LIC7K2Q9M',
  durationValue: 1,
  durationUnit: 'MONTH',
  amountDue: 500_000,
  createdAt: new Date('2026-12-09T03:00:00.000Z'),
  plan: null,
  customer: { id: 'c5', code: 'K5', fullName: 'Khách 5' },
};

interface SetupOptions {
  commissionRows?: CommissionRow[];
  loginRaw?: DashboardLoginRawRow[];
}

function setup({ commissionRows = [], loginRaw = [] }: SetupOptions = {}) {
  let now = NOW;
  let countCalls = 0;
  const prisma = {
    customer: {
      count: jest.fn(() => Promise.resolve(COUNTS[countCalls++ % COUNTS.length])),
    },
    order: { findMany: jest.fn(() => Promise.resolve([ORDER_ROW])) },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    $queryRaw: jest.fn((): Promise<DashboardLoginRawRow[]> => Promise.resolve(loginRaw)),
  };
  const settings = { get: jest.fn(() => Promise.resolve({ warnDays: WARN_DAYS })) };
  const scope = new CustomerScopeService(prisma as unknown as PrismaService);
  const revenue = {
    revenue: jest.fn((query: RevenueQuery) =>
      Promise.resolve(
        buildRevenueStats(
          query,
          (query.groupBy === 'day' ? DAY_RAW : MONTH_RAW).filter(
            (row) => row.bucket >= query.from && row.bucket <= query.to,
          ),
        ),
      ),
    ),
  };
  const commission = {
    commission: jest.fn((query: CommissionQuery): Promise<CommissionStats> =>
      Promise.resolve({
        from: query.from,
        to: query.to,
        rows: commissionRows,
        total: { orders: 0, revenue: 0, commission: 0 },
      }),
    ),
  };
  const expiry = {
    expiring: jest.fn((): Promise<ExpiringList> =>
      Promise.resolve({ items: [EXPIRING_ITEM], total: 1, page: 1, pageSize: 10 }),
    ),
  };
  const clock = { now: () => now };
  const exported = exportStub();
  const service = new DashboardService(
    prisma as unknown as PrismaService,
    scope,
    settings as unknown as SettingsService,
    revenue as unknown as RevenueService,
    commission as unknown as CommissionService,
    expiry as unknown as ExpiryService,
    exported.exports,
    new DashboardCache(clock),
    clock,
  );
  /** Câu SQL đã gộp fragment (`?` thay cho giá trị) và các giá trị của lần `$queryRaw` thứ `n`. */
  const sqlCall = (n = 0) => {
    const [strings, ...values] = prisma.$queryRaw.mock.calls[n] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const sql = Prisma.sql(strings, ...values);
    return { sql: sql.sql.replace(/\s+/g, ' '), values: sql.values };
  };
  /** `where` của các lần `customer.count`, theo thứ tự. */
  const countWheres = () =>
    (prisma.customer.count.mock.calls as unknown as [{ where: unknown }][]).map(
      ([args]) => args.where,
    );
  return {
    service,
    prisma,
    revenue,
    commission,
    expiry,
    exported,
    sqlCall,
    countWheres,
    /** Đặt đồng hồ ở mốc `at`. */
    setNow: (at: Date) => {
      now = at;
    },
  };
}

/** Số lần đã gọi các truy vấn của phần thẻ và biểu đồ. */
function summaryCalls(ctx: ReturnType<typeof setup>) {
  return {
    revenue: ctx.revenue.revenue.mock.calls.length,
    commission: ctx.commission.commission.mock.calls.length,
    transaction: ctx.prisma.$transaction.mock.calls.length,
    count: ctx.prisma.customer.count.mock.calls.length,
    queryRaw: ctx.prisma.$queryRaw.mock.calls.length,
  };
}

describe('dashboardRanges', () => {
  it('ends the 30 days today and the 12 months this month, in VN time', () => {
    expect(dashboardRanges(NOW)).toEqual({
      dayFrom: '2026-11-11',
      dayTo: '2026-12-10',
      monthFrom: '2026-01-01',
      monthTo: '2026-12-31',
      monthStart: '2026-12-01',
    });
  });

  it('is already in 2027 at 00:30 VN on 01/01/2027 (17:30Z on 31/12)', () => {
    expect(dashboardRanges(NEW_YEAR)).toEqual({
      dayFrom: '2026-12-03',
      dayTo: '2027-01-01',
      monthFrom: '2026-02-01',
      monthTo: '2027-01-31',
      monthStart: '2027-01-01',
    });
  });
});

describe('DashboardService.dashboard', () => {
  it('sends the VN day ranges to revenue, commission and the login SQL', async () => {
    const ctx = setup();
    await ctx.service.dashboard({ staffId: STAFF_A.id }, ADMIN);

    expect(ctx.revenue.revenue.mock.calls).toEqual([
      [{ from: '2026-11-11', to: '2026-12-10', groupBy: 'day', staffId: STAFF_A.id }, ADMIN],
      [{ from: '2026-01-01', to: '2026-12-31', groupBy: 'month', staffId: STAFF_A.id }, ADMIN],
    ]);
    expect(ctx.commission.commission.mock.calls).toEqual([
      [{ from: '2026-12-01', to: '2026-12-31', staffId: STAFF_A.id }, ADMIN],
    ]);
    const { sql, values } = ctx.sqlCall();
    // [00:00 VN 11/11, 00:00 VN 11/12) = [17:00Z 10/11, 17:00Z 10/12).
    expect(values.slice(0, 2)).toEqual([
      new Date('2026-11-10T17:00:00.000Z'),
      new Date('2026-12-10T17:00:00.000Z'),
    ]);
    expect(sql).toContain('FROM "LoginEvent" e');
    expect(sql).toContain('JOIN "Customer" c ON c.id = e."customerId"');
    expect(sql).toContain("e.result = 'SUCCESS'");
    expect(sql).toContain(`c."deletedAt" IS NULL`);
    // Người phụ trách của `customerScopeSql`: `staffId` của ADMIN.
    expect(values.slice(2)).toEqual([STAFF_A.id, STAFF_A.id]);
  });

  it('uses the VN new year at 00:30 VN on 01/01/2027', async () => {
    const ctx = setup();
    ctx.setNow(NEW_YEAR);
    await ctx.service.dashboard({}, ADMIN);

    expect(ctx.revenue.revenue.mock.calls.map(([query]) => query)).toEqual([
      { from: '2026-12-03', to: '2027-01-01', groupBy: 'day', staffId: undefined },
      { from: '2026-02-01', to: '2027-01-31', groupBy: 'month', staffId: undefined },
    ]);
    expect(ctx.commission.commission.mock.calls[0]?.[0]).toEqual({
      from: '2027-01-01',
      to: '2027-01-31',
      staffId: undefined,
    });
    expect(ctx.sqlCall().values.slice(0, 2)).toEqual([
      new Date('2026-12-02T17:00:00.000Z'),
      new Date('2027-01-01T17:00:00.000Z'),
    ]);
  });

  it('builds the cards and the charts from the revenue rows (TCCN 2, 3)', async () => {
    const ctx = setup({
      loginRaw: [
        { day: '2026-12-08', count: BigInt(3) },
        { day: '2026-11-11', count: 1 },
      ],
    });
    const stats = await ctx.service.dashboard({}, STAFF_A);

    expect(stats.cards).toEqual({
      totalCustomers: 6,
      active: 1,
      trial: 1,
      expiringSoon: 2,
      expired: 1,
      pendingPayment: 1,
      online: 1,
      revenueToday: 500_000,
      revenueMonth: 900_000,
      revenuePrevMonth: 400_000,
      revenueMonthChange: 125,
      ordersMonth: 3,
    });
    expect(stats.revenueDays).toHaveLength(30);
    expect(stats.revenueDays[0]).toEqual({ period: '2026-11-11', value: 0 });
    expect(stats.revenueDays.at(-1)).toEqual({ period: '2026-12-10', value: 500_000 });
    expect(stats.revenueDays.find((point) => point.period === '2026-12-05')?.value).toBe(300_000);
    expect(stats.revenueMonths.map((point) => point.period)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(stats.revenueMonths.slice(-3).map((point) => point.value)).toEqual([
      400_000, 400_000, 900_000,
    ]);
    expect(stats.newCustomerMonths).toHaveLength(12);
    expect(stats.newCustomerMonths.filter((point) => point.value > 0)).toEqual([
      { period: '2026-10', value: 1 },
    ]);
    expect(stats.loginDays).toHaveLength(30);
    expect(stats.loginDays[0]).toEqual({ period: '2026-11-11', value: 1 });
    expect(stats.loginDays.find((point) => point.period === '2026-12-08')?.value).toBe(3);
    expect(stats.loginDays.find((point) => point.period === '2026-12-09')?.value).toBe(0);
    expect(stats.loginDays.at(-1)).toEqual({ period: '2026-12-10', value: 0 });
    expect(stats.planShare).toEqual([
      { planId: PLAN_ID, planName: '1 tháng', revenue: 600_000 },
      { planId: null, planName: null, revenue: 300_000 },
    ]);
  });

  it('gives STAFF no topStaff key and never calls commission', async () => {
    const ctx = setup({ commissionRows: [commissionRow('Nhân viên A', 900_000, 1)] });
    const stats = await ctx.service.dashboard({ staffId: STAFF_B.id }, STAFF_A);

    expect('topStaff' in stats).toBe(false);
    expect(ctx.commission.commission).not.toHaveBeenCalled();
    // `staffId` đi nguyên tới `RevenueService`, nơi `creditedStaffId` bỏ qua nó với STAFF.
    const users = (ctx.revenue.revenue.mock.calls as unknown as [RevenueQuery, ScopeUser][]).map(
      ([, user]) => user,
    );
    expect(users).toEqual([STAFF_A, STAFF_A]);
    // SQL đăng nhập: luôn khách của A.
    expect(ctx.sqlCall().values.slice(2)).toEqual([STAFF_A.id, STAFF_A.id]);
  });

  it('gives ADMIN the top 5 by revenue, ties by name then id', async () => {
    const rows = [
      commissionRow('An', 100_000, 1),
      commissionRow('Bình', 900_000, 2),
      commissionRow('Chi', 200_000, 3),
      commissionRow('Dũng', 500_000, 4),
      commissionRow('Đào', 500_000, 5),
      commissionRow('Em', 50_000, 6),
      { ...commissionRow('', 300_000, 7), deleted: true },
    ];
    const ctx = setup({ commissionRows: rows });
    const stats = await ctx.service.dashboard({}, ADMIN);

    expect(stats.topStaff?.map((row) => [row.fullName, row.revenue, row.deleted])).toEqual([
      ['Bình', 900_000, false],
      ['Dũng', 500_000, false],
      ['Đào', 500_000, false],
      ['', 300_000, true],
      ['Chi', 200_000, false],
    ]);
    expect(Object.keys(stats.topStaff![0]!).sort()).toEqual([
      'deleted',
      'fullName',
      'orders',
      'revenue',
      'staffId',
    ]);
  });

  it('counts the six cards like GET /customers and online since now − 10 minutes, in one transaction', async () => {
    const ctx = setup();
    await ctx.service.dashboard({}, STAFF_A);

    expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    const scoped = (extra: unknown) => ({
      AND: [{ deletedAt: null, ownerId: STAFF_A.id }, { AND: [{ ownerId: STAFF_A.id }, extra] }],
    });
    const status = (filter: CustomerStatusFilter) =>
      scoped(customerStatusWhere(filter, NOW, WARN_DAYS));
    expect(ctx.countWheres()).toEqual([
      scoped({}),
      status(CustomerStatusFilter.ACTIVE),
      status(CustomerStatusFilter.TRIAL),
      status(CustomerStatusFilter.EXPIRING_SOON),
      status(CustomerStatusFilter.EXPIRED),
      status(CustomerStatusFilter.PENDING_PAYMENT),
      scoped({
        sessions: {
          some: { endedAt: null, lastHeartbeatAt: { gt: new Date('2026-12-10T02:50:00.000Z') } },
        },
      }),
    ]);
  });

  it('narrows the ADMIN counts by staffId, and counts everyone without it', async () => {
    const ctx = setup();
    await ctx.service.dashboard({ staffId: STAFF_B.id }, ADMIN);
    expect(ctx.countWheres()[0]).toEqual({
      AND: [{ deletedAt: null }, { AND: [{ ownerId: STAFF_B.id }, {}] }],
    });

    const all = setup();
    await all.service.dashboard({}, ADMIN);
    expect(all.countWheres()[0]).toEqual({ AND: [{ deletedAt: null }, { AND: [{}, {}] }] });
  });

  it('reads both lists fresh: 10 warn customers and the 10 oldest pending orders in scope', async () => {
    const ctx = setup();
    const stats = await ctx.service.dashboard({ staffId: STAFF_B.id }, STAFF_A);

    expect(ctx.expiry.expiring.mock.calls).toEqual([
      [{ range: 'warn', page: 1, pageSize: 10, staffId: STAFF_B.id }, STAFF_A],
    ]);
    expect(stats.expiringSoon).toEqual([EXPIRING_ITEM]);
    const [args] = ctx.prisma.order.findMany.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(args).toMatchObject({
      where: {
        AND: [
          { customer: { AND: [{ deletedAt: null, ownerId: STAFF_A.id }, {}] } },
          { AND: [{ status: 'PENDING' }, { customer: { ownerId: STAFF_A.id } }] },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 10,
    });
    expect(stats.pendingOrders).toEqual([
      {
        id: 'o1',
        transferCode: 'LIC7K2Q9M',
        customer: { id: 'c5', code: 'K5', fullName: 'Khách 5' },
        planName: null,
        durationValue: 1,
        durationUnit: 'MONTH',
        amountDue: 500_000,
        createdAt: '2026-12-09T03:00:00.000Z',
      },
    ]);
  });

  it('serves the cards from cache for 60 s per caller, but reads both lists every time (TCCN 4, 5)', async () => {
    const ctx = setup();
    const first = await ctx.service.dashboard({}, STAFF_A);
    const computed = summaryCalls(ctx);
    expect(computed).toEqual({ revenue: 2, commission: 0, transaction: 1, count: 7, queryRaw: 1 });

    ctx.setNow(new Date(NOW.getTime() + 59_999));
    const second = await ctx.service.dashboard({ staffId: STAFF_B.id }, STAFF_A);
    expect(summaryCalls(ctx)).toEqual(computed);
    expect(second.cards).toEqual(first.cards);
    expect(second).not.toBe(first);
    expect(ctx.expiry.expiring).toHaveBeenCalledTimes(2);
    expect(ctx.prisma.order.findMany).toHaveBeenCalledTimes(2);

    // Người khác: khóa khác, tính lại.
    await ctx.service.dashboard({}, STAFF_B);
    expect(summaryCalls(ctx).revenue).toBe(4);

    // Hết 60 giây (theo CLOCK): tính lại.
    ctx.setNow(new Date(NOW.getTime() + 60_000));
    await ctx.service.dashboard({}, STAFF_A);
    expect(summaryCalls(ctx).revenue).toBe(6);
  });

  it('keys ADMIN by staffId: each filter is computed once', async () => {
    const ctx = setup();
    await ctx.service.dashboard({}, ADMIN);
    await ctx.service.dashboard({ staffId: STAFF_A.id }, ADMIN);
    await ctx.service.dashboard({}, ADMIN);
    await ctx.service.dashboard({ staffId: STAFF_A.id }, ADMIN);
    expect(ctx.commission.commission).toHaveBeenCalledTimes(2);
    expect(ctx.revenue.revenue.mock.calls.map(([query]) => query.staffId)).toEqual([
      undefined,
      undefined,
      STAFF_A.id,
      STAFF_A.id,
    ]);
  });
});

describe('DashboardService.exportDashboard', () => {
  it('writes the 10 cards of UX 3.2 from the cached summary', async () => {
    const ctx = setup();
    const stats = await ctx.service.dashboard({}, STAFF_A);
    await ctx.service.exportDashboard({ format: 'xlsx' }, STAFF_A, RES);

    expect(ctx.revenue.revenue).toHaveBeenCalledTimes(2);
    expect(ctx.exported.captured).toHaveLength(1);
    const file = ctx.exported.captured[0]!;
    expect(file).toMatchObject({ res: RES, fileName: 'dashboard', sheetName: 'Dashboard' });
    expect(file.headers).toEqual(['Chỉ số', 'Giá trị']);
    expect(file.rows).toEqual([
      ['Tổng khách', 6],
      ['Đang hoạt động', 1],
      ['Dùng thử', 1],
      ['Sắp hết hạn', 2],
      ['Đã hết hạn', 1],
      ['Chờ thanh toán', 1],
      ['Đang online', 1],
      ['Doanh thu hôm nay', 500_000],
      ['Doanh thu tháng', 900_000],
      ['Số đơn tháng', 3],
    ]);
    expect(file.rows).toHaveLength(10);
    expect(file.rows[7]?.[1]).toBe(stats.cards.revenueToday);
    // File không đọc hai danh sách nhanh.
    expect(ctx.expiry.expiring).toHaveBeenCalledTimes(1);
  });
});

describe('buildTopStaff', () => {
  it('keeps at most 5 people, highest revenue first', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((n) => commissionRow(`Người ${n}`, n * 100_000, n));
    expect(buildTopStaff(rows).map((row) => row.revenue)).toEqual([
      600_000, 500_000, 400_000, 300_000, 200_000,
    ]);
    expect(buildTopStaff([])).toEqual([]);
  });
});
