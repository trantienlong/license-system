/**
 * Bảng màu dùng chung của các biểu đồ (trang thống kê, tab Sử dụng của chi tiết khách; Story 6.3,
 * 6.5): mỗi series hoặc mỗi phần của biểu đồ tròn lấy màu theo thứ tự, xoay vòng khi nhiều hơn số màu.
 */
export const CHART_COLORS: readonly string[] = [
  '#1677ff',
  '#52c41a',
  '#faad14',
  '#eb2f96',
  '#13c2c2',
  '#722ed1',
  '#fa541c',
  '#2f54eb',
];

/** Màu thứ `index` của `CHART_COLORS`, xoay vòng. */
export function chartColor(index: number): string {
  return CHART_COLORS[index % CHART_COLORS.length]!;
}
