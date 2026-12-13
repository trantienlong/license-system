/**
 * Số đếm nhóm nghìn bằng dấu chấm (`1234` → `1.234`), như tiền (`formatVnd`), không dùng `Intl`.
 * Trang Doanh thu và Hoa hồng (Story 6.3, 6.8).
 */
export function formatCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
