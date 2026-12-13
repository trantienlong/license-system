import type { ErrorCode } from './error-codes';

/** Thông điệp tiếng Việt cho từng mã lỗi API. Câu ngắn, hiển thị thẳng cho người dùng. */
export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = Object.freeze({
  VALIDATION_ERROR: 'Dữ liệu không hợp lệ.',
  BAD_REQUEST: 'Yêu cầu không hợp lệ.',
  UNAUTHORIZED: 'Bạn cần đăng nhập để tiếp tục.',
  FORBIDDEN: 'Bạn không có quyền với dữ liệu này.',
  NOT_FOUND: 'Không tìm thấy dữ liệu.',
  CONFLICT: 'Dữ liệu bị trùng hoặc đã thay đổi.',
  PAYLOAD_TOO_LARGE: 'Dữ liệu gửi lên quá lớn.',
  RATE_LIMITED: 'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau.',
  INTERNAL_ERROR: 'Hệ thống gặp lỗi. Vui lòng thử lại sau.',
  INVALID_CREDENTIALS: 'Sai tên đăng nhập hoặc mật khẩu.',
  ACCOUNT_TEMP_LOCKED: 'Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.',
  ACCOUNT_DISABLED: 'Tài khoản đã bị khóa. Liên hệ Admin.',
  MUST_CHANGE_PASSWORD: 'Bạn cần đổi mật khẩu trước khi tiếp tục.',
  INVALID_CURRENT_PASSWORD: 'Mật khẩu hiện tại không đúng.',
  USERNAME_TAKEN: 'Tên đăng nhập đã được dùng.',
  STAFF_HAS_CUSTOMERS:
    'Nhân viên còn khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.',
  RESET_TOKEN_INVALID: 'Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng.',
  SMTP_NOT_CONFIGURED: 'Chưa cấu hình SMTP. Lưu máy chủ và email người gửi trước.',
  SMTP_SEND_FAILED: 'Không gửi được email. Kiểm tra lại cấu hình SMTP.',
  DISCOUNT_CODE_TAKEN: 'Mã giảm giá đã tồn tại.',
  DISCOUNT_INVALID: 'Mã giảm giá không dùng được.',
  ORDER_NOT_PENDING: 'Đơn không còn ở trạng thái chờ thanh toán.',
  BANK_NOT_CONFIGURED: 'Chưa cấu hình tài khoản ngân hàng nhận tiền.',
  SESSION_REVOKED: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.',
  DEVICE_REVOKED: 'Máy này đã bị gỡ khỏi tài khoản. Đăng nhập lại hoặc liên hệ người bán.',
  PASSWORD_RESET: 'Mật khẩu đã được đặt lại. Đăng nhập bằng mật khẩu mới từ người bán.',
  RECEIPT_REQUIRED: 'Cần đính kèm ảnh biên lai.',
  DISCOUNT_EXHAUSTED: 'Mã giảm giá đã hết lượt.',
  VOID_NOT_LATEST: 'Chỉ hủy được giao dịch hoàn tất mới nhất của khách.',
  ORDER_NOT_COMPLETED: 'Đơn chưa hoàn tất nên chưa in được phiếu thu.',
  DEVICE_LIMIT: 'Tài khoản đã dùng hết số máy cho phép. Liên hệ người bán để gỡ bớt máy.',
  TRIAL_USED_ON_DEVICE: 'Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục.',
  SESSION_ACTIVE_ELSEWHERE: 'Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại.',
  LOCKED: 'Tài khoản đã bị khóa. Liên hệ người bán.',
  DELETED: 'Tài khoản không còn tồn tại.',
  APP_VERSION_TAKEN: 'Phiên bản này đã có trong danh sách.',
  APP_VERSION_IN_USE:
    'Phiên bản đang được chọn làm bản mới nhất hoặc tối thiểu. Bỏ chọn trước khi xóa.',
  EXPORT_TOO_LARGE: 'File xuất tối đa 50.000 dòng. Thu hẹp bộ lọc rồi xuất lại.',
  STAFF_IN_USE:
    'Không xóa vĩnh viễn được: nhân viên còn gắn với khách, đơn hoặc thông báo app. Nhân viên vẫn ở thùng rác.',
  PLAN_HAS_ORDERS:
    'Không xóa vĩnh viễn được: gói đã có đơn hoặc khách đang dùng. Gói vẫn ở thùng rác.',
  DISCOUNT_CODE_HAS_ORDERS:
    'Không xóa vĩnh viễn được: mã giảm giá đã được dùng trong đơn. Mã vẫn ở thùng rác.',
});

/**
 * Thông điệp 429 của đăng nhập phần mềm khi khóa tạm (architecture 8.5, UX 4.2). Thông điệp chung
 * `ERROR_MESSAGES.RATE_LIMITED` giữ nguyên cho throttler.
 */
export const CLIENT_LOGIN_RATE_LIMITED_MESSAGE = 'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.';

/**
 * Thông điệp 403 `LOCKED` của đăng nhập phần mềm (architecture 8.5, UX 4.2): kèm lý do khóa (đã
 * trim) khi có, không thì `ERROR_MESSAGES.LOCKED`.
 */
export function lockedMessage(reason: string | null | undefined): string {
  const text = reason?.trim() ?? '';
  return text === '' ? ERROR_MESSAGES.LOCKED : `Tài khoản đã bị khóa: ${text}. Liên hệ người bán.`;
}

/**
 * Thông điệp 403 `DEVICE_LIMIT` của đăng nhập phần mềm (architecture 8.5, UX 4.2): số máy tối đa
 * và tên các máy đang dùng, theo thứ tự truyền vào.
 */
export function deviceLimitMessage(maxDevices: number, names: readonly string[]): string {
  return `Tài khoản đang dùng trên tối đa ${maxDevices} máy: ${names.join(', ')}. Liên hệ người bán để gỡ bớt máy.`;
}
