import {
  REVENUE_NO_PLAN_LABEL,
  formatStatsPeriod,
  type RevenueStats,
} from '@license-system/shared';

/**
 * Dữ liệu của biểu đồ cột chồng thực thu theo gói (Story 6.3). File riêng (không nằm trong component)
 * vì quy tắc `react-refresh`, để test được mà không cần vẽ biểu đồ trong jsdom.
 */

/** Màu của các gói, xoay vòng theo thứ tự `plans`. */
const SERIES_COLORS = [
  '#1677ff',
  '#52c41a',
  '#faad14',
  '#eb2f96',
  '#13c2c2',
  '#722ed1',
  '#fa541c',
  '#2f54eb',
];

/** Mọi gói chồng lên nhau trong cùng một cột. */
export const REVENUE_STACK_ID = 'revenue';

/** Một phần của cột chồng: một gói có đơn trong khoảng. */
export interface RevenueChartSeries {
  /** Khóa dữ liệu trong mỗi điểm của `revenueChartData`. */
  dataKey: string;
  /** Tên trong chú thích, tooltip: tên gói, hoặc "Tự nhập" khi `planId` null. */
  name: string;
  stackId: string;
  fill: string;
}

/** Một cột: nhãn kỳ và thực thu theo khóa của từng gói có đơn trong kỳ. */
export type RevenueChartPoint = { label: string } & Record<string, string | number>;

/** Khóa dữ liệu của một gói trên biểu đồ (`planId` null là "Tự nhập"). */
function seriesKey(planId: string | null): string {
  return `plan:${planId ?? 'none'}`;
}

/** Mỗi gói trong `plans` một phần của cột chồng, theo thứ tự `plans` ("Tự nhập" cuối). */
export function revenueChartSeries(stats: RevenueStats): RevenueChartSeries[] {
  return stats.plans.map((plan, index) => ({
    dataKey: seriesKey(plan.planId),
    name: plan.planName ?? REVENUE_NO_PLAN_LABEL,
    stackId: REVENUE_STACK_ID,
    fill: SERIES_COLORS[index % SERIES_COLORS.length]!,
  }));
}

/** Mỗi kỳ một cột (nhãn `formatStatsPeriod`), thực thu của từng gói có đơn trong kỳ. */
export function revenueChartData(stats: RevenueStats): RevenueChartPoint[] {
  return stats.rows.map((row) => ({
    label: formatStatsPeriod(row.period, stats.groupBy),
    ...Object.fromEntries(row.byPlan.map((item) => [seriesKey(item.planId), item.revenue])),
  }));
}
