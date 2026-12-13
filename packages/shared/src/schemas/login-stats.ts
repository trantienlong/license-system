import { z } from 'zod';
import { CLIENT_LOGIN_RATE_LIMITED_MESSAGE, ERROR_MESSAGES } from '../messages.vi';
import { isCalendarDate } from './audit-logs';
import { PAGING_FIELDS, checkJsonPageSize, type Paginated } from './paging';
import {
  STATS_MAX_PERIODS,
  STATS_RANGE_ORDER_MESSAGE,
  STATS_RANGE_TOO_LONG_MESSAGE,
  statsPeriodCount,
} from './stats';

/**
 * Thống kê đăng nhập phần mềm (Story 6.6, FR-24, FR-102): query và phản hồi của `GET /stats/logins`,
 * `GET /customers/:id/logins`, nhãn kết quả, lý do và khách của một lượt. Dữ liệu là `LoginEvent` do
 * Story 3.2 ghi. Chỉ import `zod`, `../messages.vi`, `./audit-logs`, `./paging`, `./stats`.
 */

/** Kết quả của một lượt đăng nhập. Cùng dạng enum Prisma `LoginResult` nên gán qua lại được. */
export const LoginResult = { SUCCESS: 'SUCCESS', FAILED: 'FAILED' } as const;
export type LoginResult = (typeof LoginResult)[keyof typeof LoginResult];

/** Nhãn tiếng Việt của kết quả (ô lọc, cột Kết quả, file Excel). */
export const LOGIN_RESULT_LABELS: Readonly<Record<LoginResult, string>> = Object.freeze({
  SUCCESS: 'Thành công',
  FAILED: 'Thất bại',
});

/**
 * Lý do thất bại lọc được (`reason`): các mã lỗi mà đăng nhập phần mềm (Story 3.2) ghi vào
 * `LoginEvent.reason`. Không có `DELETED`: lượt của khách đã xóa mềm nằm ngoài phạm vi của mọi người.
 */
export const LOGIN_FAILURE_REASONS = [
  'INVALID_CREDENTIALS',
  'RATE_LIMITED',
  'LOCKED',
  'DEVICE_LIMIT',
  'TRIAL_USED_ON_DEVICE',
  'SESSION_ACTIVE_ELSEWHERE',
] as const;
export type LoginFailureReason = (typeof LOGIN_FAILURE_REASONS)[number];

/** Khách của lượt không xác định được khách (sai username, `customerId` null). */
export const LOGIN_UNKNOWN_CUSTOMER_LABEL = 'Không xác định';

/**
 * Nhãn tiếng Việt của lý do thất bại: `RATE_LIMITED` là câu mà đăng nhập phần mềm thật sự trả
 * (`CLIENT_LOGIN_RATE_LIMITED_MESSAGE`); mã có trong `ERROR_MESSAGES` là câu đó; mã lạ giữ nguyên;
 * không có lý do (lượt thành công) thì null.
 */
export function loginReasonLabel(code: string | null): string | null {
  if (code === null) {
    return null;
  }
  if (code === 'RATE_LIMITED') {
    return CLIENT_LOGIN_RATE_LIMITED_MESSAGE;
  }
  return Object.hasOwn(ERROR_MESSAGES, code)
    ? ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES]
    : code;
}

/** Một lượt đăng nhập của `GET /stats/logins`, `GET /customers/:id/logins`. */
export interface LoginEventItem {
  /** Khóa BigInt của bảng, trả dạng chuỗi. */
  id: string;
  /** ISO 8601 (UTC). */
  createdAt: string;
  /** null: không xác định được khách (sai username), chỉ ADMIN thấy. */
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  /** Username đã nhập (đã trim, chữ thường). */
  usernameAttempted: string;
  result: LoginResult;
  /** Mã lỗi khi thất bại (nhãn: `loginReasonLabel`); null khi thành công. */
  reason: string | null;
  ip: string | null;
  deviceName: string | null;
  os: string | null;
  appVersion: string | null;
}

/**
 * Tên khách của một lượt: họ tên, hoặc `Không xác định (<username đã nhập>)` khi không xác định được
 * khách.
 */
export function loginCustomerName(
  item: Pick<LoginEventItem, 'customerId' | 'customerName' | 'usernameAttempted'>,
): string {
  return item.customerId === null || item.customerName === null
    ? `${LOGIN_UNKNOWN_CUSTOMER_LABEL} (${item.usernameAttempted})`
    : item.customerName;
}

/** Một ngày (`YYYY-MM-DD`, giờ VN): số lượt thành công và thất bại. */
export interface LoginDayRow {
  period: string;
  success: number;
  failed: number;
}

/**
 * Phản hồi của `GET /stats/logins`: một trang lượt đăng nhập khớp bộ lọc (mới nhất trước) và chuỗi
 * `days` có đúng một dòng cho mỗi ngày của `[from, to]`, tăng dần (ngày không có lượt là 0 / 0).
 * Chuỗi, trang và `total` cùng một điều kiện.
 */
export interface LoginStats extends Paginated<LoginEventItem> {
  from: string;
  to: string;
  days: LoginDayRow[];
}

const calendarDate = z
  .string()
  .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' });

/**
 * Query của `GET /stats/logins` (Story 6.6, FR-102), dùng chung cho bộ lọc trang Đăng nhập. `from`,
 * `to` là ngày theo giờ VN, bắt buộc, tính cả hai đầu; số ngày tối đa `STATS_MAX_PERIODS`.
 * `customerId` ngoài phạm vi cho kết quả rỗng (không 404). `staffId` (người phụ trách) chỉ có tác dụng
 * với ADMIN: STAFF luôn chỉ thấy khách của chính mình. `format=xlsx` tải file Excel cùng bộ lọc (Story
 * 6.1), bỏ qua `page`, `pageSize`. Khóa lạ bị bỏ. Lỗi khoảng ngày gắn vào `to`.
 */
export const loginStatsQuerySchema = z
  .object({
    ...PAGING_FIELDS,
    from: calendarDate,
    to: calendarDate,
    customerId: z.uuid().toLowerCase().optional(),
    staffId: z.uuid().toLowerCase().optional(),
    result: z.enum(LoginResult).optional(),
    reason: z.enum(LOGIN_FAILURE_REASONS).optional(),
  })
  .refine((query) => query.from <= query.to, {
    path: ['to'],
    error: STATS_RANGE_ORDER_MESSAGE,
  })
  .refine(
    (query) =>
      !isCalendarDate(query.from) ||
      !isCalendarDate(query.to) ||
      statsPeriodCount(query.from, query.to, 'day') <= STATS_MAX_PERIODS,
    { path: ['to'], error: STATS_RANGE_TOO_LONG_MESSAGE },
  )
  .superRefine(checkJsonPageSize);
export type LoginStatsQueryInput = z.input<typeof loginStatsQuerySchema>;
export type LoginStatsQuery = z.output<typeof loginStatsQuerySchema>;

/**
 * Query của `GET /customers/:id/logins` (tab Lịch sử đăng nhập, Story 6.6, FR-24): phân trang, lọc
 * kết quả, `format=xlsx`. Khóa lạ bị bỏ.
 */
export const customerLoginsQuerySchema = z
  .object({
    ...PAGING_FIELDS,
    result: z.enum(LoginResult).optional(),
  })
  .superRefine(checkJsonPageSize);
export type CustomerLoginsQueryInput = z.input<typeof customerLoginsQuerySchema>;
export type CustomerLoginsQuery = z.output<typeof customerLoginsQuerySchema>;
