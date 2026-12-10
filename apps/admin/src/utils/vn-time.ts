import dayjs from 'dayjs';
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
