import {
  REVENUE_NO_PLAN_LABEL,
  commissionStaffLabel,
  formatRevenueChange,
  formatStatsPeriod,
  formatVnd,
  type DashboardCardDef,
  type DashboardCards,
  type DashboardPlanShare,
  type DashboardPoint,
  type DashboardTopStaff,
} from '@license-system/shared';
import { chartColor } from '../../utils/chart-colors';
import { formatCount } from '../../utils/format-count';

/**
 * Dữ liệu các biểu đồ và chữ của thẻ số trên Dashboard (Story 6.2). File riêng (không nằm trong
 * component) vì quy tắc `react-refresh`, để test được mà không cần vẽ biểu đồ trong jsdom.
 */

/** Một cột hoặc một điểm của biểu đồ theo ngày / tháng. */
export interface DashboardChartPoint {
  label: string;
  value: number;
}

/** Một phần của biểu đồ tròn tỉ trọng doanh thu theo gói. */
export interface PlanSharePoint {
  name: string;
  revenue: number;
  fill: string;
}

/** Một thanh của biểu đồ "Top 5 nhân viên". */
export interface TopStaffPoint {
  name: string;
  revenue: number;
}

/** Nhãn ngắn của ngày `YYYY-MM-DD`: `DD/MM` (30 cột cạnh nhau, năm đã rõ). */
export function dayLabel(period: string): string {
  return `${period.slice(8, 10)}/${period.slice(5, 7)}`;
}

/** Mỗi ngày một điểm, nhãn `DD/MM`, theo thứ tự của API. */
export function dayChartData(points: readonly DashboardPoint[]): DashboardChartPoint[] {
  return points.map((point) => ({ label: dayLabel(point.period), value: point.value }));
}

/** Mỗi tháng `YYYY-MM` một điểm, nhãn `MM/YYYY`, theo thứ tự của API. */
export function monthChartData(points: readonly DashboardPoint[]): DashboardChartPoint[] {
  return points.map((point) => ({
    label: formatStatsPeriod(point.period, 'month'),
    value: point.value,
  }));
}

/**
 * Mỗi gói có thực thu tháng này một phần, theo thứ tự của API ("Tự nhập" cuối, tên
 * `REVENUE_NO_PLAN_LABEL`). Gói chỉ có đơn 0 ₫ không có phần nào để vẽ nên bị bỏ; mảng rỗng thì nơi
 * gọi hiện `Empty`.
 */
export function planShareChartData(shares: readonly DashboardPlanShare[]): PlanSharePoint[] {
  return shares
    .filter((share) => share.revenue > 0)
    .map((share, index) => ({
      name: share.planName ?? REVENUE_NO_PLAN_LABEL,
      revenue: share.revenue,
      // Màu của các gói xoay vòng theo thứ tự, như biểu đồ của trang Doanh thu.
      fill: chartColor(index),
    }));
}

/** Mỗi nhân viên một thanh, theo thứ tự của API (thực thu giảm dần); người đã xóa ghi "(đã xóa)". */
export function topStaffChartData(rows: readonly DashboardTopStaff[]): TopStaffPoint[] {
  return rows.map((row) => ({ name: commissionStaffLabel(row), revenue: row.revenue }));
}

/** Giá trị của một thẻ: tiền bằng `formatVnd`, số đếm nhóm nghìn bằng dấu chấm. */
export function dashboardCardValue(card: DashboardCardDef, cards: DashboardCards): string {
  const value = cards[card.key];
  return card.money ? formatVnd(value) : formatCount(value);
}

/** Dòng phụ của thẻ "Doanh thu tháng": `+125% so với tháng trước`; null (tháng trước 0 ₫) thì không có. */
export function revenueChangeText(change: number | null): string | null {
  return change === null ? null : `${formatRevenueChange(change)} so với tháng trước`;
}
