/**
 * Sau chừng này mili giây mới thu hồi URL của Blob: một số trình duyệt đọc Blob sau khi `click()`
 * đã trả về, thu hồi ngay có thể làm hỏng lượt tải.
 */
export const REVOKE_DELAY_MS = 10_000;

/**
 * Lưu `blob` thành file `fileName` trên máy người dùng (ví dụ phiếu thu PDF tải bằng Bearer): tạo URL
 * tạm, bấm một link `<a download>` ẩn, gỡ link, rồi thu hồi URL sau `REVOKE_DELAY_MS`.
 */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}
