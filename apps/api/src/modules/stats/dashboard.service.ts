import { Inject, Injectable } from '@nestjs/common';
import {
  AdminRole,
  type CommissionRow,
  CustomerStatusFilter,
  DASHBOARD_CARDS,
  DASHBOARD_DAYS,
  DASHBOARD_LIST_LIMIT,
  DASHBOARD_MONTHS,
  DASHBOARD_ONLINE_MINUTES,
  DASHBOARD_TOP_STAFF_LIMIT,
  type DashboardCards,
  type DashboardPendingOrder,
  type DashboardPlanShare,
  type DashboardPoint,
  type DashboardQuery,
  type DashboardStats,
  type DashboardSummary,
  type DashboardTopStaff,
  OrderStatus,
  type RevenueRow,
  type RevenueStats,
  revenueChange,
  statsPeriods,
} from '@license-system/shared';
import type { Response } from 'express';
import { DateTime } from 'luxon';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { VN_ZONE, startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { customerStatusWhere } from '../customers/customer-status';
import { type ExportColumn, ExportService } from '../exports/export.service';
import { SettingsService } from '../settings/settings.service';
import { CommissionService } from './commission.service';
import { DashboardCache, dashboardCacheKey } from './dashboard-cache';
import { ExpiryService } from './expiry.service';
import { RevenueService, toSafeNumber } from './revenue.service';

/** Một ngày của truy vấn lượt đăng nhập. `count(*)` của PostgreSQL là `bigint`. */
export interface DashboardLoginRawRow {
  /** `YYYY-MM-DD`, ngày theo giờ VN. */
  day: string;
  count: bigint | number;
}

/** Các mốc ngày VN (`YYYY-MM-DD`, tính cả hai đầu) của Dashboard tại một thời điểm. */
export interface DashboardRanges {
  /** Ngày đầu của 30 ngày (hôm nay − 29 ngày). */
  dayFrom: string;
  /** Hôm nay. */
  dayTo: string;
  /** Ngày 1 của tháng đầu trong 12 tháng (tháng này − 11 tháng). */
  monthFrom: string;
  /** Ngày cuối của tháng này. */
  monthTo: string;
  /** Ngày 1 của tháng này. */
  monthStart: string;
}

const MINUTE_MS = 60_000;

/**
 * Mốc ngày của Dashboard tại `now`, theo giờ VN (Luxon, không phụ thuộc múi giờ của máy): 30 ngày kết
 * thúc hôm nay, 12 tháng kết thúc tháng này, và tháng này.
 */
export function dashboardRanges(now: Date): DashboardRanges {
  const today = DateTime.fromJSDate(now, { zone: VN_ZONE }).startOf('day');
  const month = today.startOf('month');
  return {
    dayFrom: today.minus({ days: DASHBOARD_DAYS - 1 }).toISODate()!,
    dayTo: today.toISODate()!,
    monthFrom: month.minus({ months: DASHBOARD_MONTHS - 1 }).toISODate()!,
    monthTo: month.endOf('month').toISODate()!,
    monthStart: month.toISODate()!,
  };
}

/** Thực thu giảm dần, cùng số thì theo họ tên (tiếng Việt), rồi theo `staffId`. */
function compareTopStaff(a: DashboardTopStaff, b: DashboardTopStaff): number {
  return (
    b.revenue - a.revenue ||
    a.fullName.localeCompare(b.fullName, 'vi') ||
    a.staffId.localeCompare(b.staffId)
  );
}

/** "Top 5 nhân viên" từ các dòng hoa hồng tháng này: thực thu giảm dần, tối đa 5 người. */
export function buildTopStaff(rows: readonly CommissionRow[]): DashboardTopStaff[] {
  return rows
    .map((row): DashboardTopStaff => ({
      staffId: row.staffId,
      fullName: row.fullName,
      deleted: row.deleted,
      orders: row.orders,
      revenue: row.revenue,
    }))
    .sort(compareTopStaff)
    .slice(0, DASHBOARD_TOP_STAFF_LIMIT);
}

/** Dòng thứ `fromEnd` tính từ cuối (0 là kỳ cuối: hôm nay hoặc tháng này). */
function rowFromEnd(stats: RevenueStats, fromEnd: number): RevenueRow {
  const row = stats.rows[stats.rows.length - 1 - fromEnd];
  if (!row) {
    throw new Error(`Thiếu kỳ thứ ${fromEnd} từ cuối của ${stats.from} – ${stats.to}`);
  }
  return row;
}

/** Thực thu tháng này theo gói, tên gói lấy từ `plans` của cùng truy vấn doanh thu. */
function planShareOf(months: RevenueStats): DashboardPlanShare[] {
  const names = new Map(months.plans.map((plan) => [plan.planId, plan.planName]));
  return rowFromEnd(months, 0).byPlan.map((item) => ({
    planId: item.planId,
    planName: names.get(item.planId) ?? null,
    revenue: item.revenue,
  }));
}

/**
 * Ghép phần thẻ và biểu đồ: số tiền, số đơn, khách mới từ hai lần `RevenueService.revenue` (30 ngày
 * và 12 tháng), số khách từ `counts`, lượt đăng nhập đã điền đủ 30 ngày. `topStaff` chỉ có khi có
 * `commission` (người gọi là ADMIN).
 */
export function buildDashboardSummary(input: {
  days: RevenueStats;
  months: RevenueStats;
  counts: Omit<
    DashboardCards,
    'revenueToday' | 'revenueMonth' | 'revenuePrevMonth' | 'revenueMonthChange' | 'ordersMonth'
  >;
  loginDays: DashboardPoint[];
  commission: readonly CommissionRow[] | null;
}): DashboardSummary {
  const { days, months, counts, loginDays, commission } = input;
  const month = rowFromEnd(months, 0);
  const prevMonth = rowFromEnd(months, 1);
  const cards: DashboardCards = {
    ...counts,
    revenueToday: rowFromEnd(days, 0).revenue,
    revenueMonth: month.revenue,
    revenuePrevMonth: prevMonth.revenue,
    revenueMonthChange: revenueChange(month.revenue, prevMonth.revenue),
    ordersMonth: month.orders,
  };
  return {
    cards,
    revenueDays: days.rows.map((row) => ({ period: row.period, value: row.revenue })),
    revenueMonths: months.rows.map((row) => ({ period: row.period, value: row.revenue })),
    newCustomerMonths: months.rows.map((row) => ({ period: row.period, value: row.newCustomers })),
    loginDays,
    planShare: planShareOf(months),
    ...(commission === null ? {} : { topStaff: buildTopStaff(commission) }),
  };
}

const PENDING_ORDER_SELECT = {
  id: true,
  transferCode: true,
  durationValue: true,
  durationUnit: true,
  amountDue: true,
  createdAt: true,
  plan: { select: { name: true } },
  customer: { select: { id: true, code: true, fullName: true } },
} as const satisfies Prisma.OrderSelect;

/** Một dòng của file `dashboard`: nhãn thẻ và giá trị. */
interface DashboardFileRow {
  label: string;
  value: number;
}

/** Cột của file `dashboard` (Story 6.2 TCCN 8): mọi giá trị định dạng `#,##0`. */
const EXPORT_COLUMNS: readonly ExportColumn<DashboardFileRow>[] = [
  { header: 'Chỉ số', width: 24, value: (row) => row.label },
  { header: 'Giá trị', width: 18, type: 'money', value: (row) => row.value },
];

/** Mỗi thẻ của `DASHBOARD_CARDS` một dòng, theo thứ tự UX 3.2. */
async function* dashboardFileRows(cards: DashboardCards): AsyncGenerator<DashboardFileRow> {
  for (const card of DASHBOARD_CARDS) {
    yield { label: card.label, value: cards[card.key] };
  }
}

/**
 * Dashboard (Story 6.2, FR-100, UX 3.2, architecture 10). Chỉ đọc: không ghi nhật ký.
 * - Số về khách (sáu thẻ đầu, "Đang online", lượt đăng nhập, hai danh sách) theo người phụ trách hiện
 *   tại qua `CustomerScopeService` (STAFF luôn chính mình, `staffId` bị bỏ qua; ADMIN có `staffId` thì
 *   thu hẹp theo `ownerId`); khách đã xóa mềm không tính. Sáu thẻ đầu dùng đúng điều kiện của
 *   `counts` ở `GET /customers` (`customerStatusWhere`, `now` của `CLOCK`, `license.warnDays`).
 * - Số tính từ đơn hoàn tất (doanh thu, số đơn, khách mới, tỉ trọng theo gói, top 5) theo người được
 *   tính doanh số, chỉ qua `RevenueService.revenue` và `CommissionService.commission` (không có truy
 *   vấn doanh thu thứ hai).
 * - Phần thẻ và biểu đồ được cache 60 giây theo người gọi (`DashboardCache`); hai danh sách nhanh
 *   đọc mới mỗi lần gọi. File Excel dùng cùng phần đã cache, nên số trùng với JSON cùng cửa sổ cache.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly settings: SettingsService,
    private readonly revenue: RevenueService,
    private readonly commission: CommissionService,
    private readonly expiry: ExpiryService,
    private readonly exports: ExportService,
    private readonly cache: DashboardCache,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `GET /stats/dashboard`: phần thẻ và biểu đồ (cache) cùng hai danh sách nhanh (luôn mới), chạy
   * song song. Trả object mới, không sửa giá trị trong cache.
   */
  async dashboard(query: DashboardQuery, user: ScopeUser): Promise<DashboardStats> {
    const [summary, expiring, pendingOrders] = await Promise.all([
      this.summary(query, user),
      this.expiry.expiring(
        { range: 'warn', page: 1, pageSize: DASHBOARD_LIST_LIMIT, staffId: query.staffId },
        user,
      ),
      this.pendingOrders(query, user),
    ]);
    return { ...summary, expiringSoon: expiring.items, pendingOrders };
  }

  /**
   * `GET /stats/dashboard?format=xlsx`: file `dashboard`, mỗi thẻ của `DASHBOARD_CARDS` một dòng (Chỉ
   * số, Giá trị), số lấy từ cùng phần đã cache với JSON.
   */
  async exportDashboard(query: DashboardQuery, user: ScopeUser, res: Response): Promise<void> {
    const summary = await this.summary(query, user);
    await this.exports.stream(res, {
      fileName: 'dashboard',
      sheetName: 'Dashboard',
      columns: EXPORT_COLUMNS,
      rowsIterator: dashboardFileRows(summary.cards),
    });
  }

  /** Phần thẻ và biểu đồ: còn trong cache của người gọi thì dùng lại, không thì tính và lưu. */
  private async summary(query: DashboardQuery, user: ScopeUser): Promise<DashboardSummary> {
    const key = dashboardCacheKey(user, query.staffId);
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const summary = await this.computeSummary(query, user);
    this.cache.set(key, summary);
    return summary;
  }

  /** Các truy vấn của phần thẻ và biểu đồ, chạy song song với cùng `now`. */
  private async computeSummary(query: DashboardQuery, user: ScopeUser): Promise<DashboardSummary> {
    const now = this.clock.now();
    const ranges = dashboardRanges(now);
    const { staffId } = query;
    const [days, months, counts, loginDays, commission] = await Promise.all([
      this.revenue.revenue(
        { from: ranges.dayFrom, to: ranges.dayTo, groupBy: 'day', staffId },
        user,
      ),
      this.revenue.revenue(
        { from: ranges.monthFrom, to: ranges.monthTo, groupBy: 'month', staffId },
        user,
      ),
      this.customerCounts(query, user, now),
      this.loginDays(query, user, ranges),
      user.role === AdminRole.ADMIN
        ? this.commission.commission({ from: ranges.monthStart, to: ranges.monthTo, staffId }, user)
        : null,
    ]);
    return buildDashboardSummary({
      days,
      months,
      counts,
      loginDays,
      commission: commission?.rows ?? null,
    });
  }

  /**
   * Sáu thẻ về khách (điều kiện của `counts` ở `GET /customers`) và "Đang online" (khách có ít nhất
   * một phiên chưa kết thúc, heartbeat cuối sau `now − 10 phút`): 7 lần đếm trong một transaction.
   */
  private async customerCounts(query: DashboardQuery, user: ScopeUser, now: Date) {
    const { warnDays } = await this.settings.get('license');
    const ownerId = this.scope.customerOwnerId(user, query.staffId);
    const onlineSince = new Date(now.getTime() - DASHBOARD_ONLINE_MINUTES * MINUTE_MS);
    const count = (extra: Prisma.CustomerWhereInput) =>
      this.prisma.customer.count({
        where: this.scope.customerWhere(user, {
          AND: [ownerId === null ? {} : { ownerId }, extra],
        }),
      });
    const byStatus = (filter: CustomerStatusFilter) =>
      count(customerStatusWhere(filter, now, warnDays));
    const [totalCustomers, active, trial, expiringSoon, expired, pendingPayment, online] =
      await this.prisma.$transaction([
        count({}),
        byStatus(CustomerStatusFilter.ACTIVE),
        byStatus(CustomerStatusFilter.TRIAL),
        byStatus(CustomerStatusFilter.EXPIRING_SOON),
        byStatus(CustomerStatusFilter.EXPIRED),
        byStatus(CustomerStatusFilter.PENDING_PAYMENT),
        count({ sessions: { some: { endedAt: null, lastHeartbeatAt: { gt: onlineSince } } } }),
      ]);
    return { totalCustomers, active, trial, expiringSoon, expired, pendingPayment, online };
  }

  /**
   * Lượt đăng nhập thành công mỗi ngày VN của 30 ngày, chỉ của khách trong phạm vi (người phụ trách
   * hiện tại, chưa xóa mềm). `LoginEvent` chưa có quan hệ Prisma tới `Customer`, nên lọc bằng SQL thô
   * có tham số `JOIN "Customer"`; lượt không gắn khách (`customerId` null) không được tính. Ngày không
   * có lượt nào là 0.
   */
  private async loginDays(
    query: DashboardQuery,
    user: ScopeUser,
    ranges: DashboardRanges,
  ): Promise<DashboardPoint[]> {
    const gte = startOfVnDate(ranges.dayFrom);
    const lt = vnStartOfDayAfter(startOfVnDate(ranges.dayTo), 1);
    // `to_char` trả chuỗi: `date` không bị đọc thành `Date` UTC.
    const rows = await this.prisma.$queryRaw<DashboardLoginRawRow[]>`
      SELECT to_char((e."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day,
             count(*) AS count
      FROM "LoginEvent" e
      JOIN "Customer" c ON c.id = e."customerId"
      WHERE e.result = 'SUCCESS'
        AND e."createdAt" >= ${gte}
        AND e."createdAt" < ${lt}
        AND ${this.scope.customerScopeSql(user, query.staffId)}
      GROUP BY 1`;
    const byDay = new Map(rows.map((row) => [row.day, toSafeNumber(row.count)]));
    return statsPeriods(ranges.dayFrom, ranges.dayTo, 'day').map((period) => ({
      period,
      value: byDay.get(period) ?? 0,
    }));
  }

  /**
   * Tối đa 10 đơn chờ thanh toán của khách trong phạm vi (`orderWhere`; ADMIN có `staffId` thì chỉ
   * khách người đó phụ trách), tạo sớm nhất trước (chờ lâu nhất lên đầu).
   */
  private async pendingOrders(
    query: DashboardQuery,
    user: ScopeUser,
  ): Promise<DashboardPendingOrder[]> {
    const ownerId = this.scope.customerOwnerId(user, query.staffId);
    const rows = await this.prisma.order.findMany({
      where: this.scope.orderWhere(user, {
        AND: [{ status: OrderStatus.PENDING }, ownerId === null ? {} : { customer: { ownerId } }],
      }),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: DASHBOARD_LIST_LIMIT,
      select: PENDING_ORDER_SELECT,
    });
    return rows.map((row) => ({
      id: row.id,
      transferCode: row.transferCode,
      customer: row.customer,
      planName: row.plan?.name ?? null,
      durationValue: row.durationValue,
      durationUnit: row.durationUnit,
      amountDue: row.amountDue,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
