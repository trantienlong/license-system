/**
 * Bảng màu dùng chung của các biểu đồ (trang thống kê, tab Sử dụng của chi tiết khách; Story 6.3,
 * 6.5): mỗi series hoặc mỗi phần của biểu đồ tròn lấy màu theo thứ tự, xoay vòng khi nhiều hơn số màu.
 */
export const CHART_COLORS: readonly string[] = [
  '#4f46e5',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
  '#f97316',
  '#3b82f6',
];

/** Màu thứ `index` của `CHART_COLORS`, xoay vòng. */
export function chartColor(index: number): string {
  return CHART_COLORS[index % CHART_COLORS.length]!;
}
