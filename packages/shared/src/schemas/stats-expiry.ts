import { z } from 'zod';
import type { CustomerListItem } from './customers';
import { PAGING_FIELDS, type Paginated, checkJsonPageSize } from './paging';

/**
 * Lịch hết hạn (Story 6.4, FR-105, architecture 7.1, 10): query và phản hồi của
 * `GET /stats/expiry-calendar` và `GET /stats/expiring`, nhãn các tab của trang `/expiry`. Chỉ import
 * `zod`, `./paging`, `./customers` (kiểu).
 */

/**
 * Các tab danh sách của trang Lịch hết hạn, theo thứ tự hiển thị (`range` của `GET /stats/expiring`):
 * hết hạn trong hôm nay, còn ≤ `warnDays` ngày (bộ lọc "Sắp hết hạn" của danh sách khách), trong 7
 * ngày, trong 30 ngày, đã hết hạn (bộ lọc "Hết hạn"). Khách bị khóa, chờ thanh toán không ở tab nào.
 */
export const EXPIRY_RANGES = ['today', 'warn', '7d', '30d', 'expired'] as const;
export type ExpiryRange = (typeof EXPIRY_RANGES)[number];

/** Nhãn tab của một `range`; số ngày của `warn` lấy từ `warnDays` (FR-132). */
export function expiryRangeLabel(range: ExpiryRange, warnDays: number): string {
  switch (range) {
    case 'today':
      return 'Hôm nay';
    case 'warn':
      return `Trong ${warnDays} ngày`;
    case '7d':
      return '7 ngày';
    case '30d':
      return '30 ngày';
    case 'expired':
      return 'Đã hết hạn chưa gia hạn';
  }
}

export const EXPIRY_MONTH_MESSAGE = 'Tháng không hợp lệ, cần dạng YYYY-MM.';

/**
 * `YYYY-MM`, năm 1000 đến 9999: mốc đầu tháng theo giờ VN không rơi vào năm 0 (PostgreSQL không có
 * năm 0, như phát hiện của Story 6.3).
 */
const MONTH_PATTERN = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

const month = z
  .string({ error: EXPIRY_MONTH_MESSAGE })
  .regex(MONTH_PATTERN, { error: EXPIRY_MONTH_MESSAGE });

/** Người phụ trách cần xem; chỉ có tác dụng với ADMIN (STAFF luôn là chính mình). */
const staffId = z.uuid().toLowerCase().optional();

/**
 * Query của `GET /stats/expiry-calendar`: tháng `YYYY-MM` (bắt buộc, theo giờ VN), `staffId` lọc theo
 * người phụ trách (bỏ qua với STAFF). Không xuất Excel. Khóa lạ bị bỏ.
 */
export const expiryCalendarQuerySchema = z.object({ month, staffId });
export type ExpiryCalendarQueryInput = z.input<typeof expiryCalendarQuerySchema>;
export type ExpiryCalendarQuery = z.output<typeof expiryCalendarQuerySchema>;

/**
 * Query của `GET /stats/expiring`: `range` (bắt buộc), `staffId` lọc theo người phụ trách (bỏ qua với
 * STAFF), phân trang; `format=xlsx` tải file Excel cùng tab và thứ tự, bỏ qua `page`, `pageSize`
 * (Story 6.1, `paging.ts`). Khóa lạ bị bỏ.
 */
export const expiringQuerySchema = z
  .object({ ...PAGING_FIELDS, range: z.enum(EXPIRY_RANGES), staffId })
  .superRefine(checkJsonPageSize);
export type ExpiringQueryInput = z.input<typeof expiringQuerySchema>;
export type ExpiringQuery = z.output<typeof expiringQuerySchema>;

/** Số khách hết hạn trong một ngày. */
export interface ExpiryCalendarDay {
  /** `YYYY-MM-DD`, ngày theo giờ VN. */
  date: string;
  count: number;
}

/**
 * Phản hồi của `GET /stats/expiry-calendar`: số khách (trong phạm vi, chưa xóa, kể cả khách bị khóa)
 * hết hạn theo từng ngày VN của tháng; chỉ ngày có khách, tăng dần.
 */
export interface ExpiryCalendar {
  month: string;
  days: ExpiryCalendarDay[];
}

/**
 * Phản hồi của `GET /stats/expiring`: dòng như danh sách khách (`CustomerListItem`; STAFF không nhận
 * khóa `createdBy`, `owner`). Tab sắp hết hạn theo hạn tăng dần, tab `expired` theo hạn giảm dần,
 * cùng hạn thì theo mã.
 */
export type ExpiringList = Paginated<CustomerListItem>;
