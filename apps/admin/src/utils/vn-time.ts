import dayjs, { type Dayjs } from 'dayjs';
import 'dayjs/locale/vi';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

/** Múi giờ nghiệp vụ (AGENTS.md quy tắc 5). */
export const VN_TZ = 'Asia/Ho_Chi_Minh';

dayjs.extend(utc);
dayjs.extend(timezone);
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
