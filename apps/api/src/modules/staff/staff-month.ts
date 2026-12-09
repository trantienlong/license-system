import { DateTime } from 'luxon';

/** Zone nghiệp vụ (AGENTS.md quy tắc 5). Story 2.1 gom các helper ngày VN vào `common/time/vnTime.ts`. */
const VN_ZONE = 'Asia/Ho_Chi_Minh';

/** Khoảng `[gte, lt)` dùng thẳng trong điều kiện Prisma. */
export interface DateRange {
  gte: Date;
  lt: Date;
}

/** Tháng chứa `now` theo giờ VN: `[00:00 VN ngày 1, 00:00 VN ngày 1 tháng sau)`. */
export function vnMonthRange(now: Date): DateRange {
  const start = DateTime.fromJSDate(now, { zone: VN_ZONE }).startOf('month');
  return { gte: start.toJSDate(), lt: start.plus({ months: 1 }).toJSDate() };
}
