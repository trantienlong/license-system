import { EXPIRY_RANGES, type ExpiryRange } from '@license-system/shared';

/** Tab chế độ lịch tháng (không phải một `range` của `GET /stats/expiring`). */
export const CALENDAR_TAB = 'calendar';

/** Tab của trang Lịch hết hạn: các tab danh sách (`range`), rồi "Lịch". */
export type ExpiryTab = ExpiryRange | typeof CALENDAR_TAB;

/** Các tab theo thứ tự hiển thị (UX 3.9). */
export const EXPIRY_TABS: readonly ExpiryTab[] = [...EXPIRY_RANGES, CALENDAR_TAB];

/** Tab mở khi URL không có `tab` hoặc `tab` lạ. */
export const DEFAULT_EXPIRY_TAB: ExpiryTab = 'today';

/** `?tab=` của URL: một giá trị của `EXPIRY_TABS`; thiếu hoặc lạ thì tab "Hôm nay". */
export function parseExpiryTab(raw: string | null): ExpiryTab {
  return raw !== null && (EXPIRY_TABS as readonly string[]).includes(raw)
    ? (raw as ExpiryTab)
    : DEFAULT_EXPIRY_TAB;
}
