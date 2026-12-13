import type { CustomerUsage } from '@license-system/shared';

/**
 * Dữ liệu biểu đồ của tab Sử dụng (Story 6.5). File riêng (không nằm trong component) vì quy tắc
 * `react-refresh`, để test được mà không cần vẽ biểu đồ trong jsdom.
 */

/** Một cột của biểu đồ phút mỗi ngày. */
export interface MinutesPoint {
  label: string;
  minutes: number;
}

/** Mỗi ngày một cột (nhãn `DD/MM`), số phút dùng trong ngày. */
export function customerUsageChartData(usage: CustomerUsage): MinutesPoint[] {
  return usage.points.map((point) => ({
    label: `${point.date.slice(8, 10)}/${point.date.slice(5, 7)}`,
    minutes: point.minutes,
  }));
}
