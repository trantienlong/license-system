import {
  STATS_GROUP_BY_LABELS,
  USAGE_UNKNOWN_LABEL,
  formatOneDecimal,
  formatStatsPeriod,
  minutesToHours,
  type UsageShare,
  type UsageStats,
} from '@license-system/shared';
import { chartColor } from '../../utils/chart-colors';

/**
 * Dữ liệu các biểu đồ và chữ hiển thị của trang Sử dụng (Story 6.5). File riêng (không nằm trong
 * component) vì quy tắc `react-refresh`, để test được mà không cần vẽ biểu đồ trong jsdom.
 */

const EMPTY = '—';

/** Màu của mục "Không rõ" trên biểu đồ tròn: xám, để không lẫn với các giá trị thật. */
export const USAGE_UNKNOWN_COLOR = '#bfbfbf';

/** Cách nhóm của biểu đồ Tổng giờ (chỉ đổi dữ liệu trên máy, không gửi request). */
export type UsageHoursGroupBy = 'day' | 'month';

export const USAGE_HOURS_GROUP_BY_OPTIONS: readonly { value: UsageHoursGroupBy; label: string }[] =
  [
    { value: 'day', label: STATS_GROUP_BY_LABELS.day },
    { value: 'month', label: STATS_GROUP_BY_LABELS.month },
  ];

/** Một điểm của biểu đồ đường DAU. */
export interface DauPoint {
  label: string;
  activeCustomers: number;
}

/** Một cột của biểu đồ Tổng giờ. */
export interface HoursPoint {
  label: string;
  hours: number;
}

/** Một phần của biểu đồ tròn phiên bản / hệ điều hành. */
export interface SharePoint {
  name: string;
  sessions: number;
  fill: string;
}

/** Trung bình mỗi phiên: `52,5 phút`; không có phiên thì `—`. */
export function formatSessionMinutes(value: number | null): string {
  return value === null ? EMPTY : `${formatOneDecimal(value)} phút`;
}

/** Mỗi ngày của khoảng một điểm (nhãn `DD/MM/YYYY`), số khách hoạt động. */
export function dauChartData(stats: UsageStats): DauPoint[] {
  return stats.days.map((row) => ({
    label: formatStatsPeriod(row.period, 'day'),
    activeCustomers: row.activeCustomers,
  }));
}

/** Tổng giờ mỗi ngày (`DD/MM/YYYY`) hoặc mỗi tháng (`MM/YYYY`), giờ bằng `minutesToHours`. */
export function hoursChartData(stats: UsageStats, groupBy: UsageHoursGroupBy): HoursPoint[] {
  const rows = groupBy === 'day' ? stats.days : stats.months;
  return rows.map((row) => ({
    label: formatStatsPeriod(row.period, groupBy),
    hours: minutesToHours(row.minutes),
  }));
}

/**
 * Mỗi mục của phân bố một phần của biểu đồ tròn, theo thứ tự của API (nhiều phiên trước, "Không rõ"
 * cuối). Mục `null` mang nhãn `USAGE_UNKNOWN_LABEL` và màu xám.
 */
export function shareChartData(shares: readonly UsageShare[]): SharePoint[] {
  return shares.map((share, index) => ({
    name: share.value ?? USAGE_UNKNOWN_LABEL,
    sessions: share.sessions,
    fill: share.value === null ? USAGE_UNKNOWN_COLOR : chartColor(index),
  }));
}
