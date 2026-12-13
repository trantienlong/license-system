/**
 * Mã lỗi API (AGENTS.md quy tắc 10). Giá trị bằng tên khóa, dạng UPPER_SNAKE.
 * Thông điệp tiếng Việt tương ứng nằm ở `messages.vi.ts` (`ERROR_MESSAGES`).
 * Story sau thêm mã mới thì thêm vào đây và vào `ERROR_MESSAGES`.
 */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  // Đăng nhập web admin (Story 1.4)
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_TEMP_LOCKED: 'ACCOUNT_TEMP_LOCKED',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  // Đổi mật khẩu web admin (Story 1.6)
  MUST_CHANGE_PASSWORD: 'MUST_CHANGE_PASSWORD',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  // Quản lý nhân viên (Story 1.10)
  USERNAME_TAKEN: 'USERNAME_TAKEN',
  STAFF_HAS_CUSTOMERS: 'STAFF_HAS_CUSTOMERS',
  // Quên mật khẩu web admin, email thử SMTP (Story 1.7)
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
  SMTP_NOT_CONFIGURED: 'SMTP_NOT_CONFIGURED',
  SMTP_SEND_FAILED: 'SMTP_SEND_FAILED',
  // Mã giảm giá (Story 2.6)
  DISCOUNT_CODE_TAKEN: 'DISCOUNT_CODE_TAKEN',
  // Đơn hàng (Story 2.7): mã giảm giá bị từ chối khi báo giá / tạo đơn (422, `details.reason`),
  // thao tác chỉ làm được trên đơn chờ thanh toán (409).
  DISCOUNT_INVALID: 'DISCOUNT_INVALID',
  ORDER_NOT_PENDING: 'ORDER_NOT_PENDING',
  // VietQR (Story 2.8): chưa lưu ngân hàng nhận tiền (BIN, số tài khoản) nên không sinh được QR (409).
  BANK_NOT_CONFIGURED: 'BANK_NOT_CONFIGURED',
  // Client API, phiên phần mềm đã kết thúc hoặc không dùng được (Story 3.3, architecture 7.4, 8.5;
  // 401, không có envelope). `PASSWORD_RESET` khác hằng số nhật ký `AuditAction.PASSWORD_RESET`.
  SESSION_REVOKED: 'SESSION_REVOKED',
  DEVICE_REVOKED: 'DEVICE_REVOKED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  // Xác nhận đã thu (Story 2.9, 422): thiếu ảnh biên lai khi Cấu hình bắt buộc
  // (`license.requireReceiptImage`), mã giảm giá của đơn đã hết lượt lúc xác nhận.
  RECEIPT_REQUIRED: 'RECEIPT_REQUIRED',
  DISCOUNT_EXHAUSTED: 'DISCOUNT_EXHAUSTED',
  // Hủy giao dịch (Story 2.11, 409): đơn không hoàn tất, hoặc không phải đơn hoàn tất mới nhất của
  // khách (`newExpiresAt` khác hạn hiện tại của khách).
  VOID_NOT_LATEST: 'VOID_NOT_LATEST',
  // Phiếu thu (Story 2.13, 409): chỉ in được phiếu thu của đơn hoàn tất hoặc đã hủy giao dịch.
  ORDER_NOT_COMPLETED: 'ORDER_NOT_COMPLETED',
  // Đăng nhập phần mềm (Story 3.2, architecture 7.3, 8.5). `LOCKED`, `DELETED`, `DEVICE_LIMIT`,
  // `TRIAL_USED_ON_DEVICE`: 403 kèm envelope ký ở `details.envelope` (cùng tên với `status` của
  // envelope); `SESSION_ACTIVE_ELSEWHERE`: 409 không envelope (chính sách `REJECT_NEW`).
  DEVICE_LIMIT: 'DEVICE_LIMIT',
  TRIAL_USED_ON_DEVICE: 'TRIAL_USED_ON_DEVICE',
  SESSION_ACTIVE_ELSEWHERE: 'SESSION_ACTIVE_ELSEWHERE',
  LOCKED: 'LOCKED',
  DELETED: 'DELETED',
  // Phiên bản app (Story 3.4, 409): tạo trùng số phiên bản đã có, xóa phiên bản đang được chọn làm
  // bản mới nhất hoặc tối thiểu (`PUT /settings/app`).
  APP_VERSION_TAKEN: 'APP_VERSION_TAKEN',
  APP_VERSION_IN_USE: 'APP_VERSION_IN_USE',
  // Xuất Excel (Story 6.1, 413): bộ lọc khớp quá `EXPORT_MAX_ROWS` dòng, `details: { limit }`. Khác
  // `PAYLOAD_TOO_LARGE` (dữ liệu gửi lên quá lớn).
  EXPORT_TOO_LARGE: 'EXPORT_TOO_LARGE',
  // Thùng rác (Story 7.1, 409): xóa vĩnh viễn nhân viên còn bị khách, đơn hoặc thông báo app trỏ tới
  // (`details: StaffInUseDetails`), gói đã có đơn hoặc còn là gói hiện tại của khách, mã giảm giá đã
  // có đơn. Bản ghi vẫn ở thùng rác.
  STAFF_IN_USE: 'STAFF_IN_USE',
  PLAN_HAS_ORDERS: 'PLAN_HAS_ORDERS',
  DISCOUNT_CODE_HAS_ORDERS: 'DISCOUNT_CODE_HAS_ORDERS',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Một trường sai trong lỗi `VALIDATION_ERROR`. `field` là đường dẫn nối bằng dấu chấm
 * (ví dụ `items.0.name`). `field` rỗng (`''`) nghĩa là lỗi áp cho cả body, không cho một trường
 * nào (body không phải object, hoặc refine ở cấp object).
 */
export interface ValidationFieldError {
  field: string;
  message: string;
}

/** `details` của lỗi `VALIDATION_ERROR`. */
export interface ValidationErrorDetails {
  fields: ValidationFieldError[];
}

/** Thân phản hồi lỗi chung của API: `{ error: { code, message, details } }`. `details` luôn là object. */
export interface ApiErrorBody<Details extends object = Record<string, unknown>> {
  error: {
    code: ErrorCode;
    message: string;
    details: Details;
  };
}
