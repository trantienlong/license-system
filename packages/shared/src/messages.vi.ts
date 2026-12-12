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
});
