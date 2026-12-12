import { Injectable } from '@nestjs/common';
import {
  type RevenuePlanSeries,
  type RevenueQuery,
  type RevenueRow,
  type RevenueStats,
  type RevenueTotals,
  type StatsGroupBy,
  formatStatsPeriod,
  statsPeriods,
} from '@license-system/shared';
import type { Response } from 'express';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService } from '../exports/export.service';

/** Một nhóm (kỳ, gói) của truy vấn doanh thu. `count` / `sum` của PostgreSQL là `bigint`. */
export interface RevenueRawRow {
  /** `YYYY-MM-DD` của đầu kỳ (giờ VN). */
  bucket: string;
  planId: string | null;
  planName: string | null;
  orders: bigint | number;
  newCustomers: bigint | number;
  renewals: bigint | number;
  listTotal: bigint | number;
  discount: bigint | number;
  revenue: bigint | number;
}

/** Số ký tự của mã kỳ lấy từ đầu `bucket`. */
const PERIOD_LENGTH: Readonly<Record<StatsGroupBy, number>> = { day: 10, month: 7, year: 4 };

const TOTAL_KEYS = [
  'orders',
  'newCustomers',
  'renewals',
  'listTotal',
  'discount',
  'revenue',
] as const satisfies readonly (keyof RevenueTotals)[];

/** Dòng "Tổng" ở cuối file Excel. */
const TOTAL_LABEL = 'Tổng';

/**
 * `bigint` (hoặc số) của PostgreSQL sang `number`. Không an toàn (vượt `Number.MAX_SAFE_INTEGER`) thì
 * ném lỗi, không làm tròn.
 */
export function toSafeNumber(value: bigint | number): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`Số thống kê không phải số nguyên an toàn: ${String(value)}`);
  }
  return n;
}

function zeroTotals(): RevenueTotals {
  return { orders: 0, newCustomers: 0, renewals: 0, listTotal: 0, discount: 0, revenue: 0 };
}

/** Cộng `add` vào `into`, kiểm số nguyên an toàn sau mỗi phép cộng. */
function addTotals(into: RevenueTotals, add: RevenueTotals): void {
  for (const key of TOTAL_KEYS) {
    into[key] = toSafeNumber(into[key] + add[key]);
  }
}

/** Khóa của gói trong `Map` (`null` là đơn tự nhập thời hạn). */
function planKey(planId: string | null): string {
  return planId ?? '';
}

/**
 * Gói có đơn trong khoảng theo tên (`localeCompare` tiếng Việt, cùng tên thì theo id), "Tự nhập"
 * (`planId` null) cuối.
 */
function comparePlans(a: RevenuePlanSeries, b: RevenuePlanSeries): number {
  if (a.planId === null || b.planId === null) {
    return a.planId === b.planId ? 0 : a.planId === null ? 1 : -1;
  }
  return (
    (a.planName ?? '').localeCompare(b.planName ?? '', 'vi') || a.planId.localeCompare(b.planId)
  );
}

/**
 * Gộp các nhóm (kỳ, gói) của SQL thành phản hồi: mỗi kỳ của `[from, to]` đúng một dòng, tăng dần
 * (kỳ không có đơn có mọi số bằng 0), thực thu theo gói của từng kỳ (thứ tự như `plans`), `total`
 * bằng Σ các dòng.
 */
export function buildRevenueStats(
  query: RevenueQuery,
  raw: readonly RevenueRawRow[],
): RevenueStats {
  const { from, to, groupBy } = query;
  const rows = statsPeriods(from, to, groupBy).map((period): RevenueRow => ({
    period,
    ...zeroTotals(),
    byPlan: [],
  }));
  const rowByPeriod = new Map(rows.map((row) => [row.period, row]));
  const plans = new Map<string, RevenuePlanSeries>();
  const byPlan = new Map<RevenueRow, Map<string, number>>();
  for (const item of raw) {
    const period = item.bucket.slice(0, PERIOD_LENGTH[groupBy]);
    const row = rowByPeriod.get(period);
    if (!row) {
      // Đơn đã lọc theo `[from, to]` nên kỳ luôn có trong danh sách.
      throw new Error(`Kỳ ${period} nằm ngoài khoảng ${from} – ${to}`);
    }
    const amounts: RevenueTotals = {
      orders: toSafeNumber(item.orders),
      newCustomers: toSafeNumber(item.newCustomers),
      renewals: toSafeNumber(item.renewals),
      listTotal: toSafeNumber(item.listTotal),
      discount: toSafeNumber(item.discount),
      revenue: toSafeNumber(item.revenue),
    };
    addTotals(row, amounts);
    const key = planKey(item.planId);
    if (!plans.has(key)) {
      plans.set(key, {
        planId: item.planId,
        planName: item.planId === null ? null : item.planName,
      });
    }
    let rowPlans = byPlan.get(row);
    if (!rowPlans) {
      rowPlans = new Map();
      byPlan.set(row, rowPlans);
    }
    rowPlans.set(key, toSafeNumber((rowPlans.get(key) ?? 0) + amounts.revenue));
  }
  const sortedPlans = [...plans.values()].sort(comparePlans);
  const total = zeroTotals();
  for (const row of rows) {
    const rowPlans = byPlan.get(row);
    if (rowPlans) {
      row.byPlan = sortedPlans
        .filter((plan) => rowPlans.has(planKey(plan.planId)))
        .map((plan) => ({ planId: plan.planId, revenue: rowPlans.get(planKey(plan.planId))! }));
    }
    addTotals(total, row);
  }
  return { from, to, groupBy, total, rows, plans: sortedPlans };
}

/** Một dòng của file `doanh-thu`: kỳ (đã ghi nhãn) hoặc "Tổng", và các chỉ số của nó. */
interface RevenueFileRow {
  label: string;
  totals: RevenueTotals;
}

/** Cột của file `doanh-thu` (Story 6.3 TCCN 7). */
const EXPORT_COLUMNS: readonly ExportColumn<RevenueFileRow>[] = [
  { header: 'Kỳ', width: 14, value: (row) => row.label },
  { header: 'Số đơn', width: 10, type: 'int', value: (row) => row.totals.orders },
  { header: 'Khách mới', width: 12, type: 'int', value: (row) => row.totals.newCustomers },
  { header: 'Lượt gia hạn', width: 14, type: 'int', value: (row) => row.totals.renewals },
  { header: 'Tổng gốc', width: 16, type: 'money', value: (row) => row.totals.listTotal },
  { header: 'Giảm giá', width: 16, type: 'money', value: (row) => row.totals.discount },
  { header: 'Thực thu', width: 16, type: 'money', value: (row) => row.totals.revenue },
];

/** Các dòng của file: mỗi kỳ một dòng theo thứ tự của `rows`, rồi dòng "Tổng". */
async function* revenueFileRows(stats: RevenueStats): AsyncGenerator<RevenueFileRow> {
  for (const row of stats.rows) {
    yield { label: formatStatsPeriod(row.period, stats.groupBy), totals: row };
  }
  yield { label: TOTAL_LABEL, totals: stats.total };
}

/**
 * Doanh thu và số lượng bán (Story 6.3, FR-104, architecture mục 10). Chỉ đơn `COMPLETED` có `paidAt`
 * trong `[00:00 VN của from, 00:00 VN của ngày sau to)`, nhóm kỳ theo giờ VN. Lọc theo người được tính
 * doanh số (`creditedToId`, qua `CustomerScopeService.creditedStaffId`), không qua điều kiện khách:
 * đơn của khách đã xóa mềm vẫn được tính, số khớp `StaffService.stats` (ngoại lệ AGENTS.md quy tắc 1,
 * chỉ trả số tổng hợp). Chỉ đọc: không ghi nhật ký.
 */
@Injectable()
export class RevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly exports: ExportService,
  ) {}

  /**
   * `GET /stats/revenue`: mỗi kỳ một dòng, theo gói và tổng. Public để Dashboard (Story 6.2) dùng
   * lại cùng truy vấn.
   */
  async revenue(query: RevenueQuery, user: ScopeUser): Promise<RevenueStats> {
    const gte = startOfVnDate(query.from);
    const lt = vnStartOfDayAfter(startOfVnDate(query.to), 1);
    const staffId = this.scope.creditedStaffId(user, query.staffId);
    const planId = query.planId ?? null;
    // Một truy vấn, nhóm theo (kỳ, gói). Cách nhóm là tham số của `date_trunc`, không nối chuỗi.
    // `to_char` trả chuỗi: `timestamp` không zone không bị đọc thành `Date` UTC.
    const raw = await this.prisma.$queryRaw<RevenueRawRow[]>`
      SELECT to_char(date_trunc(${query.groupBy}::text, o."paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                     'YYYY-MM-DD') AS bucket,
             o."planId" AS "planId",
             p.name AS "planName",
             count(*) AS orders,
             count(*) FILTER (WHERE o.type = 'NEW') AS "newCustomers",
             count(*) FILTER (WHERE o.type = 'RENEWAL') AS renewals,
             coalesce(sum(o."listPrice"), 0) AS "listTotal",
             coalesce(sum(o."discountAmount"), 0) AS discount,
             coalesce(sum(o."amountReceived"), 0) AS revenue
      FROM "Order" o
      LEFT JOIN "Plan" p ON p.id = o."planId"
      WHERE o.status = 'COMPLETED'
        AND o."paidAt" >= ${gte}
        AND o."paidAt" < ${lt}
        AND (${staffId}::uuid IS NULL OR o."creditedToId" = ${staffId}::uuid)
        AND (${planId}::uuid IS NULL OR o."planId" = ${planId}::uuid)
      GROUP BY 1, 2, 3`;
    return buildRevenueStats(query, raw);
  }

  /**
   * `GET /stats/revenue?format=xlsx`: file `doanh-thu`, mỗi kỳ một dòng và dòng "Tổng" ở cuối, số lấy
   * từ chính `revenue()` nên khớp JSON cùng tham số. Tối đa `STATS_MAX_PERIODS` kỳ (nhỏ hơn
   * `EXPORT_MAX_ROWS`), nên không cần `assertWithinLimit`.
   */
  async exportRevenue(query: RevenueQuery, user: ScopeUser, res: Response): Promise<void> {
    const stats = await this.revenue(query, user);
    await this.exports.stream(res, {
      fileName: 'doanh-thu',
      sheetName: 'Doanh thu',
      columns: EXPORT_COLUMNS,
      rowsIterator: revenueFileRows(stats),
    });
  }
}
