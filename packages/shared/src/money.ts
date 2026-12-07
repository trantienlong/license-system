/** Khoảng trắng không ngắt dòng, để số tiền và ký hiệu `₫` luôn nằm cùng một dòng. */
const NBSP = ' ';

/**
 * Định dạng số tiền VND (số nguyên, AGENTS.md quy tắc 6): `1250000` → `1.250.000 ₫`.
 * Tự nhóm nghìn bằng dấu chấm, không dùng `Intl`, để kết quả không phụ thuộc dữ liệu ICU.
 * Dấu cách trước `₫` là NBSP.
 *
 * @throws {RangeError} khi `amount` không phải số nguyên an toàn (số lẻ, `NaN`, `Infinity`, quá lớn).
 */
export function formatVnd(amount: number): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`Số tiền phải là số nguyên an toàn, nhận ${String(amount)}`);
  }
  const digits = String(Math.abs(amount));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${amount < 0 ? '-' : ''}${grouped}${NBSP}₫`;
}
