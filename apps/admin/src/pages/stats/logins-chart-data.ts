import { LOGIN_RESULT_LABELS, formatStatsPeriod, type LoginStats } from '@license-system/shared';

/**
 * Dữ liệu của biểu đồ cột chồng thành công / thất bại theo ngày của trang Đăng nhập (Story 6.6). File
 * riêng (không nằm trong component) vì quy tắc `react-refresh`, để test được mà không cần vẽ biểu đồ
 * trong jsdom.
 */

/** Thành công và thất bại chồng lên nhau trong cùng một cột. */
export const LOGINS_STACK_ID = 'logins';

/** Màu của phần thành công (xanh) và thất bại (đỏ). */
export const LOGIN_SUCCESS_COLOR = '#52c41a';
export const LOGIN_FAILED_COLOR = '#ff4d4f';

/** Một phần của cột chồng. */
export interface LoginChartSeries {
  dataKey: 'success' | 'failed';
  name: string;
  stackId: string;
  fill: string;
}

/** Thành công ở dưới, thất bại ở trên. */
export const LOGIN_CHART_SERIES: readonly LoginChartSeries[] = [
  {
    dataKey: 'success',
    name: LOGIN_RESULT_LABELS.SUCCESS,
    stackId: LOGINS_STACK_ID,
    fill: LOGIN_SUCCESS_COLOR,
  },
  {
    dataKey: 'failed',
    name: LOGIN_RESULT_LABELS.FAILED,
    stackId: LOGINS_STACK_ID,
    fill: LOGIN_FAILED_COLOR,
  },
];

/** Một cột: nhãn ngày `DD/MM/YYYY`, số lượt thành công và thất bại. */
export interface LoginChartPoint {
  label: string;
  success: number;
  failed: number;
}

/** Mỗi ngày của khoảng một cột (ngày không có lượt là 0 / 0), theo thứ tự của API. */
export function loginChartData(stats: Pick<LoginStats, 'days'>): LoginChartPoint[] {
  return stats.days.map((row) => ({
    label: formatStatsPeriod(row.period, 'day'),
    success: row.success,
    failed: row.failed,
  }));
}
