import { z } from 'zod';
import { PAGING_FIELDS, checkJsonPageSize } from './paging';

/**
 * Thống kê theo tài khoản (Story 6.7, FR-103): query và dòng của `GET /stats/accounts`. Mỗi khách
 * trong phạm vi một dòng, số cộng dồn từ trước tới nay (không có khoảng thời gian). Chỉ import `zod`,
 * `./paging`.
 */

/** Cột sắp xếp được của bảng Tài khoản (khóa của `AccountStatsItem`). */
export const ACCOUNT_SORT_FIELDS = [
  'code',
  'fullName',
  'totalPaid',
  'renewals',
  'firstActivatedAt',
  'expiresAt',
  'usageMinutes',
  'loginCount',
  'lastSeenAt',
] as const;
export type AccountSortField = (typeof ACCOUNT_SORT_FIELDS)[number];

/**
 * Cách sắp xếp: `cột:chiều`. Khách không có giá trị ngày (chưa kích hoạt, chưa online) luôn ở cuối,
 * cùng giá trị thì theo mã tăng dần.
 */
export const ACCOUNT_SORTS = [
  'code:asc',
  'code:desc',
  'fullName:asc',
  'fullName:desc',
  'totalPaid:asc',
  'totalPaid:desc',
  'renewals:asc',
  'renewals:desc',
  'firstActivatedAt:asc',
  'firstActivatedAt:desc',
  'expiresAt:asc',
  'expiresAt:desc',
  'usageMinutes:asc',
  'usageMinutes:desc',
  'loginCount:asc',
  'loginCount:desc',
  'lastSeenAt:asc',
  'lastSeenAt:desc',
] as const;
export type AccountSort = (typeof ACCOUNT_SORTS)[number];
export const DEFAULT_ACCOUNT_SORT: AccountSort = 'code:asc';

/**
 * Query của `GET /stats/accounts` (Story 6.7, FR-103), dùng chung cho trang Tài khoản. `staffId`
 * (người phụ trách) chỉ có tác dụng với ADMIN: STAFF luôn chỉ thấy khách của chính mình. `sort` chỉ
 * nhận `ACCOUNT_SORTS`. `format=xlsx` tải file Excel cùng phạm vi và `sort` (Story 6.1), bỏ qua
 * `page`, `pageSize`. Khóa lạ bị bỏ.
 */
export const accountStatsQuerySchema = z
  .object({
    ...PAGING_FIELDS,
    staffId: z.uuid().toLowerCase().optional(),
    sort: z.enum(ACCOUNT_SORTS).default(DEFAULT_ACCOUNT_SORT),
  })
  .superRefine(checkJsonPageSize);
export type AccountStatsQueryInput = z.input<typeof accountStatsQuerySchema>;
export type AccountStatsQuery = z.output<typeof accountStatsQuerySchema>;

/**
 * Một khách của `GET /stats/accounts`. Tiền là VND số nguyên; giờ dùng trả bằng phút (hiển thị bằng
 * `minutesToHours` / `formatHours`); ngày là ISO 8601 (UTC) hoặc null.
 */
export interface AccountStatsItem {
  customerId: string;
  code: string;
  fullName: string;
  /** Σ `amountReceived` của đơn hoàn tất (ai được tính doanh số cũng vậy). */
  totalPaid: number;
  /** Số đơn gia hạn hoàn tất. */
  renewals: number;
  /** null: chưa kích hoạt. */
  firstActivatedAt: string | null;
  /** null: chưa kích hoạt. */
  expiresAt: string | null;
  /** Σ `UsageDaily.minutes`. */
  usageMinutes: number;
  /** Σ `UsageDaily.sessions` (mỗi lần đăng nhập thành công một phiên). */
  loginCount: number;
  /** null: chưa từng online. */
  lastSeenAt: string | null;
}
