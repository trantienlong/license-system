/**
 * Tỉ lệ phần trăm kiểu Việt Nam (tỉ lệ hoa hồng: trang Nhân viên, file `nhan-vien`, trang và file
 * Hoa hồng): tối đa 2 chữ số thập phân, dấu phẩy thập phân, nhóm nghìn bằng dấu chấm, bỏ số 0 cuối
 * (`10.5` → `10,5%`, `7.25` → `7,25%`, `0` → `0%`, `100` → `100%`). Không dùng `Intl`, để kết quả
 * không phụ thuộc dữ liệu ICU (như `formatVnd`). Làm tròn như `toFixed(2)` (giá trị thập phân gần
 * nhất, nửa thì ra xa số 0).
 *
 * @throws {RangeError} khi `value` không hữu hạn (`NaN`, `Infinity`) hoặc lớn tới mức `toFixed` ghi
 * dạng mũ (từ `1e21`).
 */
export function formatPercent(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e21) {
    throw new RangeError(`Tỉ lệ phải là số hữu hạn, nhận ${String(value)}`);
  }
  const fixed = Math.abs(value).toFixed(2);
  const [integer = '0', fraction = ''] = fixed.split('.');
  const decimals = fraction.replace(/0+$/, '');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  // Số âm làm tròn về 0 (ví dụ -0,001) ghi `0%`, không `-0%`.
  const sign = value < 0 && /[1-9]/.test(fixed) ? '-' : '';
  return `${sign}${grouped}${decimals === '' ? '' : `,${decimals}`}%`;
}
