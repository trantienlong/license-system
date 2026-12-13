import { type CustomerColor, SOON_DAYS } from '../../components/customer-color';

const MS_PER_DAY = 86_400_000;

/** Số ngày từ 1970-01-01 của một ngày `YYYY-MM-DD` (phép tính lịch thuần, không theo múi giờ). */
function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

/**
 * Màu badge của một ngày trên lịch hết hạn (UX 3.9; mức theo số ngày còn lại của ngày đó, cùng thang
 * màu với UX mục 1 nguyên tắc 2): ngày đã qua đỏ, còn ≤ `warnDays` ngày cam, ≤ 7 ngày vàng, còn lại
 * xanh lá. `date`, `today` là ngày theo giờ VN, dạng `YYYY-MM-DD`.
 */
export function expiryDayColor(date: string, today: string, warnDays: number): CustomerColor {
  const days = dayNumber(date) - dayNumber(today);
  if (days < 0) {
    return 'red';
  }
  if (days <= warnDays) {
    return 'orange';
  }
  if (days <= SOON_DAYS) {
    return 'gold';
  }
  return 'green';
}
