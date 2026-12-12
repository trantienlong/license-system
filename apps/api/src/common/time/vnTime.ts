import { DurationUnit } from '@license-system/shared';
import { DateTime } from 'luxon';

/**
 * Ngày giờ nghiệp vụ theo giờ VN (AGENTS.md quy tắc 5, `architecture.md` 6.1). Mọi hàm nhận mốc
 * tường minh (`now` lấy từ `Clock`) và đặt zone `Asia/Ho_Chi_Minh` rõ ràng, nên kết quả không phụ
 * thuộc múi giờ của máy chủ.
 */
export const VN_ZONE = 'Asia/Ho_Chi_Minh';

/** Khoảng `[gte, lt)` dùng thẳng trong điều kiện Prisma. */
export interface DateRange {
  gte: Date;
  lt: Date;
}

/**
 * Hạn mới khi cộng thời hạn (PRD FR-46). Còn hạn (`current > now`) thì cộng từ ngày hết hạn, ngược
 * lại (đã hết hạn hoặc chưa kích hoạt) cộng từ hôm nay theo giờ VN. Cộng tháng theo lịch, tháng đích
 * thiếu ngày thì lấy ngày cuối tháng (31/01 + 1 tháng = 28/02). Kết quả luôn là 23:59:59.000 giờ VN.
 * Hạn chỉ được đổi qua các luồng ở AGENTS.md quy tắc 3, không cộng ngày bằng tay.
 */
export function computeNewExpiry(
  current: Date | null,
  now: Date,
  value: number,
  unit: DurationUnit,
): Date {
  const active = current !== null && current.getTime() > now.getTime();
  const base = DateTime.fromJSDate(active ? current : now, { zone: VN_ZONE }).startOf('day');
  const end = base.plus(
    unit === DurationUnit.DAY
      ? { days: value }
      : unit === DurationUnit.MONTH
        ? { months: value }
        : { years: value },
  );
  return end.endOf('day').set({ millisecond: 0 }).toJSDate();
}

/**
 * 23:59:59 giờ VN của ngày `YYYY-MM-DD`. Chỉ dùng cho `CustomersService.setExpiry` (6.4) và ngày
 * kết thúc của mã giảm giá (`DiscountCode.endsAt`, Story 2.6). Không dùng để tính hạn dùng của khách
 * ở luồng khác (AGENTS.md quy tắc 3).
 *
 * @throws {RangeError} khi chuỗi không phải ngày hợp lệ, để `Invalid Date` không lọt xuống DB.
 */
export function endOfVnDay(date: string): Date {
  const day = DateTime.fromFormat(date, 'yyyy-MM-dd', { zone: VN_ZONE });
  if (!day.isValid) {
    throw new RangeError(`Ngày không hợp lệ: ${JSON.stringify(date)}`);
  }
  return day.endOf('day').set({ millisecond: 0 }).toJSDate();
}

/**
 * Số ngày lịch còn lại theo giờ VN: ngày của `expiresAt` trừ hôm nay. 0 = hết hạn trong hôm nay,
 * âm = đã qua ngày hết hạn. Còn hạn hay không luôn quyết định bằng `expiresAt > now`, không bằng
 * `daysLeft`.
 */
export function daysLeft(expiresAt: Date, now: Date): number {
  const e = DateTime.fromJSDate(expiresAt, { zone: VN_ZONE }).startOf('day');
  const n = DateTime.fromJSDate(now, { zone: VN_ZONE }).startOf('day');
  return Math.round(e.diff(n, 'days').days);
}

/**
 * Ngày giờ theo giờ VN của `d`, dạng `dd/MM/yyyy HH:mm` (24 giờ), cho chữ ghi một lần lúc tạo (ví
 * dụ nội dung thông báo của Story 5.1). Không phụ thuộc múi giờ của máy chủ.
 */
export function formatVnDateTime(d: Date): string {
  return DateTime.fromJSDate(d, { zone: VN_ZONE }).toFormat('dd/MM/yyyy HH:mm');
}

/** Ngày lịch giờ VN của `d`, dạng `YYYY-MM-DD` (ví dụ khóa ngày của `UsageDaily`). */
export function vnDate(d: Date): string {
  return DateTime.fromJSDate(d, { zone: VN_ZONE }).toISODate()!;
}

/** 00:00:00 giờ VN của ngày chứa `d` (17:00 UTC hôm trước). */
export function vnStartOfDay(d: Date): Date {
  return DateTime.fromJSDate(d, { zone: VN_ZONE }).startOf('day').toJSDate();
}

/**
 * 00:00:00 giờ VN của ngày `YYYY-MM-DD` (17:00 UTC hôm trước), ví dụ mốc `gte` của bộ lọc theo ngày.
 *
 * @throws {RangeError} khi chuỗi không phải ngày hợp lệ, để `Invalid Date` không lọt xuống DB.
 */
export function startOfVnDate(date: string): Date {
  const day = DateTime.fromFormat(date, 'yyyy-MM-dd', { zone: VN_ZONE });
  if (!day.isValid) {
    throw new RangeError(`Ngày không hợp lệ: ${JSON.stringify(date)}`);
  }
  return day.startOf('day').toJSDate();
}

/**
 * 00:00:00 giờ VN của ngày thứ `days` sau ngày (giờ VN) chứa `d`. `days = 1` là mốc loại trừ (`lt`)
 * của chính ngày đó; `vnStartOfDayAfter(now, warnDays + 1)` là đầu ngày sau ngày hôm nay +
 * `warnDays`.
 */
export function vnStartOfDayAfter(d: Date, days: number): Date {
  return DateTime.fromJSDate(d, { zone: VN_ZONE }).startOf('day').plus({ days }).toJSDate();
}

/** Tháng chứa `now` theo giờ VN: `[00:00 VN ngày 1, 00:00 VN ngày 1 tháng sau)`. */
export function vnMonthRange(now: Date): DateRange {
  const start = DateTime.fromJSDate(now, { zone: VN_ZONE }).startOf('month');
  return { gte: start.toJSDate(), lt: start.plus({ months: 1 }).toJSDate() };
}
