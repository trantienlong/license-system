/**
 * Nhãn của mã có trong danh sách hằng số (ví dụ `AUDIT_ACTION_LABELS`); mã lạ (dòng nhật ký cũ có
 * mã đã bỏ) hiện nguyên mã.
 */
export function labelOf(labels: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(labels, code) ? (labels[code] ?? code) : code;
}
