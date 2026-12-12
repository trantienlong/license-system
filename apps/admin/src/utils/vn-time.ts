import dayjs, { type Dayjs } from 'dayjs';
import 'dayjs/locale/vi';
import relativeTime from 'dayjs/plugin/relativeTime';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

/** Múi giờ nghiệp vụ (AGENTS.md quy tắc 5). */
export const VN_TZ = 'Asia/Ho_Chi_Minh';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(relativeTime);
dayjs.locale('vi');
dayjs.tz.setDefault(VN_TZ);

/** Mốc thời gian (ISO UTC từ API hoặc `Date`) theo giờ VN, dạng `DD/MM/YYYY HH:mm`. */
export function formatVnDateTime(value: string | Date): string {
  return dayjs(value).tz(VN_TZ).format('DD/MM/YYYY HH:mm');
}

/** Ngày theo giờ VN của một mốc thời gian (ISO UTC từ API hoặc `Date`), dạng `DD/MM/YYYY`. */
export function formatVnDate(value: string | Date): string {
  return dayjs(value).tz(VN_TZ).format('DD/MM/YYYY');
}

/** Ngày theo giờ VN của một mốc thời gian, dạng `YYYY-MM-DD` (như ngày gửi lên API). */
export function vnDateString(value: string | Date): string {
  return dayjs(value).tz(VN_TZ).format('YYYY-MM-DD');
}

/**
 * Ngày theo giờ VN của một mốc thời gian, dạng `Dayjs` lúc 00:00 giờ máy, để đặt vào `DatePicker`
 * (ô chọn ngày hiện và trả ngày theo lịch của máy). `format('YYYY-MM-DD')` của kết quả trả lại đúng
 * ngày VN đó.
 */
export function vnDay(value: string | Date): Dayjs {
  // dayjs đọc chuỗi `YYYY-MM-DD` (không có giờ) là 00:00 giờ máy.
  return dayjs(vnDateString(value));
}

/** Ngày giờ không múi giờ, đủ tới mili giây (để đổi qua lại không mất gì). */
const WALL_CLOCK_FORMAT = 'YYYY-MM-DDTHH:mm:ss.SSS';

/**
 * Ngày giờ VN của một mốc thời gian, dạng `Dayjs` giờ máy mang đúng ngày giờ VN đó, để đặt vào
 * `DatePicker showTime` (ô chọn hiện và trả ngày giờ theo đồng hồ của máy). Ví dụ
 * `2026-12-12T01:00:00.000Z` thành 08:00 ngày 12/12/2026 dù máy ở múi giờ nào.
 * `vnWallClockToIso` đổi ngược lại.
 */
export function vnWallClock(value: string | Date): Dayjs {
  // dayjs đọc chuỗi ngày giờ không có múi giờ là giờ máy.
  return dayjs(dayjs(value).tz(VN_TZ).format(WALL_CLOCK_FORMAT));
}

/**
 * Mốc ISO UTC của ngày giờ VN mà ô chọn trả về (`Dayjs` giờ máy, như của `vnWallClock`): 08:00 ngày
 * 12/12/2026 thành `2026-12-12T01:00:00.000Z`.
 */
export function vnWallClockToIso(day: Dayjs): string {
  return dayjs.tz(day.format(WALL_CLOCK_FORMAT), VN_TZ).toISOString();
}

/**
 * Khoảng cách từ một mốc thời gian (ISO UTC từ API hoặc `Date`) tới `now` (mặc định bây giờ), bằng
 * tiếng Việt, ví dụ "5 phút trước", "2 giờ trước" (chuông thông báo, UX 3.11).
 */
export function formatRelativeTime(value: string | Date, now: string | Date = new Date()): string {
  return dayjs(value).from(dayjs(now));
}
