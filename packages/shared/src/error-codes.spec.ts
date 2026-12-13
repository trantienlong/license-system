import { describe, expect, it } from 'vitest';
import {
  CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
  ERROR_MESSAGES,
  ErrorCode,
  deviceLimitMessage,
  lockedMessage,
} from './index';

describe('ErrorCode', () => {
  it('has values equal to keys', () => {
    for (const [key, value] of Object.entries(ErrorCode)) {
      expect(value).toBe(key);
    }
  });

  it('uses UPPER_SNAKE codes', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(code).toMatch(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/);
    }
  });

  it('covers the codes the API filter maps to', () => {
    expect(Object.values(ErrorCode)).toEqual(
      expect.arrayContaining([
        'VALIDATION_ERROR',
        'BAD_REQUEST',
        'UNAUTHORIZED',
        'FORBIDDEN',
        'NOT_FOUND',
        'CONFLICT',
        'PAYLOAD_TOO_LARGE',
        'RATE_LIMITED',
        'INTERNAL_ERROR',
      ]),
    );
  });
});

describe('ERROR_MESSAGES', () => {
  it('has a non-empty message for every code and nothing else', () => {
    expect(Object.keys(ERROR_MESSAGES).sort()).toEqual(Object.values(ErrorCode).sort());
    for (const code of Object.values(ErrorCode)) {
      expect(ERROR_MESSAGES[code].trim()).not.toBe('');
    }
  });

  it('uses the validation message of the API contract', () => {
    expect(ERROR_MESSAGES.VALIDATION_ERROR).toBe('Dữ liệu không hợp lệ.');
  });

  it('has the admin login messages shown by the login page', () => {
    expect(ERROR_MESSAGES.INVALID_CREDENTIALS).toBe('Sai tên đăng nhập hoặc mật khẩu.');
    expect(ERROR_MESSAGES.ACCOUNT_TEMP_LOCKED).toBe(
      'Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.',
    );
    expect(ERROR_MESSAGES.ACCOUNT_DISABLED).toBe('Tài khoản đã bị khóa. Liên hệ Admin.');
  });

  it('has the change-password messages', () => {
    expect(ERROR_MESSAGES.MUST_CHANGE_PASSWORD).toBe('Bạn cần đổi mật khẩu trước khi tiếp tục.');
    expect(ERROR_MESSAGES.INVALID_CURRENT_PASSWORD).toBe('Mật khẩu hiện tại không đúng.');
  });

  it('has the forgot-password and SMTP test messages', () => {
    expect(ERROR_MESSAGES.RESET_TOKEN_INVALID).toBe(
      'Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng.',
    );
    expect(ERROR_MESSAGES.SMTP_NOT_CONFIGURED).toBe(
      'Chưa cấu hình SMTP. Lưu máy chủ và email người gửi trước.',
    );
    expect(ERROR_MESSAGES.SMTP_SEND_FAILED).toBe(
      'Không gửi được email. Kiểm tra lại cấu hình SMTP.',
    );
  });

  it('has the discount code message', () => {
    expect(ErrorCode.DISCOUNT_CODE_TAKEN).toBe('DISCOUNT_CODE_TAKEN');
    expect(ERROR_MESSAGES.DISCOUNT_CODE_TAKEN).toBe('Mã giảm giá đã tồn tại.');
  });

  it('has the order messages of Story 2.7', () => {
    expect(ErrorCode.DISCOUNT_INVALID).toBe('DISCOUNT_INVALID');
    expect(ERROR_MESSAGES.DISCOUNT_INVALID).toBe('Mã giảm giá không dùng được.');
    expect(ErrorCode.ORDER_NOT_PENDING).toBe('ORDER_NOT_PENDING');
    expect(ERROR_MESSAGES.ORDER_NOT_PENDING).toBe('Đơn không còn ở trạng thái chờ thanh toán.');
  });

  it('has the VietQR message of Story 2.8', () => {
    expect(ErrorCode.BANK_NOT_CONFIGURED).toBe('BANK_NOT_CONFIGURED');
    expect(ERROR_MESSAGES.BANK_NOT_CONFIGURED).toBe('Chưa cấu hình tài khoản ngân hàng nhận tiền.');
  });

  it('has the client session messages of Story 3.3 (architecture 8.5)', () => {
    expect(ErrorCode.SESSION_REVOKED).toBe('SESSION_REVOKED');
    expect(ErrorCode.DEVICE_REVOKED).toBe('DEVICE_REVOKED');
    expect(ErrorCode.PASSWORD_RESET).toBe('PASSWORD_RESET');
    expect(ERROR_MESSAGES.SESSION_REVOKED).toBe(
      'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.',
    );
    expect(ERROR_MESSAGES.DEVICE_REVOKED).toBe(
      'Máy này đã bị gỡ khỏi tài khoản. Đăng nhập lại hoặc liên hệ người bán.',
    );
    expect(ERROR_MESSAGES.PASSWORD_RESET).toBe(
      'Mật khẩu đã được đặt lại. Đăng nhập bằng mật khẩu mới từ người bán.',
    );
  });

  it('has the order confirmation messages of Story 2.9', () => {
    expect(ErrorCode.RECEIPT_REQUIRED).toBe('RECEIPT_REQUIRED');
    expect(ERROR_MESSAGES.RECEIPT_REQUIRED).toBe('Cần đính kèm ảnh biên lai.');
    expect(ErrorCode.DISCOUNT_EXHAUSTED).toBe('DISCOUNT_EXHAUSTED');
    expect(ERROR_MESSAGES.DISCOUNT_EXHAUSTED).toBe('Mã giảm giá đã hết lượt.');
  });

  it('has the void message of Story 2.11', () => {
    expect(ErrorCode.VOID_NOT_LATEST).toBe('VOID_NOT_LATEST');
    expect(ERROR_MESSAGES.VOID_NOT_LATEST).toBe(
      'Chỉ hủy được giao dịch hoàn tất mới nhất của khách.',
    );
  });

  it('has the receipt message of Story 2.13', () => {
    expect(ErrorCode.ORDER_NOT_COMPLETED).toBe('ORDER_NOT_COMPLETED');
    expect(ERROR_MESSAGES.ORDER_NOT_COMPLETED).toBe(
      'Đơn chưa hoàn tất nên chưa in được phiếu thu.',
    );
  });

  it('has the client login messages of Story 3.2 (architecture 8.5, UX 4.2)', () => {
    for (const code of [
      'DEVICE_LIMIT',
      'TRIAL_USED_ON_DEVICE',
      'SESSION_ACTIVE_ELSEWHERE',
      'LOCKED',
      'DELETED',
    ] as const) {
      expect(ErrorCode[code]).toBe(code);
    }
    expect(ERROR_MESSAGES.DEVICE_LIMIT).toBe(
      'Tài khoản đã dùng hết số máy cho phép. Liên hệ người bán để gỡ bớt máy.',
    );
    expect(ERROR_MESSAGES.TRIAL_USED_ON_DEVICE).toBe(
      'Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục.',
    );
    expect(ERROR_MESSAGES.SESSION_ACTIVE_ELSEWHERE).toBe(
      'Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại.',
    );
    expect(ERROR_MESSAGES.LOCKED).toBe('Tài khoản đã bị khóa. Liên hệ người bán.');
    expect(ERROR_MESSAGES.DELETED).toBe('Tài khoản không còn tồn tại.');
  });

  it('has the app version messages of Story 3.4', () => {
    expect(ErrorCode.APP_VERSION_TAKEN).toBe('APP_VERSION_TAKEN');
    expect(ErrorCode.APP_VERSION_IN_USE).toBe('APP_VERSION_IN_USE');
    expect(ERROR_MESSAGES.APP_VERSION_TAKEN).toBe('Phiên bản này đã có trong danh sách.');
    expect(ERROR_MESSAGES.APP_VERSION_IN_USE).toBe(
      'Phiên bản đang được chọn làm bản mới nhất hoặc tối thiểu. Bỏ chọn trước khi xóa.',
    );
  });

  it('has the export message of Story 6.1, naming the 50.000-row limit', () => {
    expect(ErrorCode.EXPORT_TOO_LARGE).toBe('EXPORT_TOO_LARGE');
    expect(ERROR_MESSAGES.EXPORT_TOO_LARGE).toBe(
      'File xuất tối đa 50.000 dòng. Thu hẹp bộ lọc rồi xuất lại.',
    );
  });

  it('has the trash purge messages of Story 7.1, saying why the record stays in the trash', () => {
    expect(ErrorCode.STAFF_IN_USE).toBe('STAFF_IN_USE');
    expect(ErrorCode.PLAN_HAS_ORDERS).toBe('PLAN_HAS_ORDERS');
    expect(ErrorCode.DISCOUNT_CODE_HAS_ORDERS).toBe('DISCOUNT_CODE_HAS_ORDERS');
    expect(ERROR_MESSAGES.STAFF_IN_USE).toBe(
      'Không xóa vĩnh viễn được: nhân viên còn gắn với khách, đơn hoặc thông báo app. Nhân viên vẫn ở thùng rác.',
    );
    expect(ERROR_MESSAGES.PLAN_HAS_ORDERS).toBe(
      'Không xóa vĩnh viễn được: gói đã có đơn hoặc khách đang dùng. Gói vẫn ở thùng rác.',
    );
    expect(ERROR_MESSAGES.DISCOUNT_CODE_HAS_ORDERS).toBe(
      'Không xóa vĩnh viễn được: mã giảm giá đã được dùng trong đơn. Mã vẫn ở thùng rác.',
    );
  });

  it('keeps the generic RATE_LIMITED message and has the client login one', () => {
    expect(ERROR_MESSAGES.RATE_LIMITED).toBe('Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau.');
    expect(CLIENT_LOGIN_RATE_LIMITED_MESSAGE).toBe(
      'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.',
    );
  });

  it('has the staff management messages', () => {
    expect(ERROR_MESSAGES.USERNAME_TAKEN).toBe('Tên đăng nhập đã được dùng.');
    expect(ERROR_MESSAGES.STAFF_HAS_CUSTOMERS).toBe(
      'Nhân viên còn khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.',
    );
  });
});

describe('lockedMessage', () => {
  it('adds the lock reason (trimmed) to the LOCKED message', () => {
    expect(lockedMessage('Nợ tiền')).toBe('Tài khoản đã bị khóa: Nợ tiền. Liên hệ người bán.');
    expect(lockedMessage('  Nợ tiền \n')).toBe('Tài khoản đã bị khóa: Nợ tiền. Liên hệ người bán.');
  });

  it.each([null, undefined, '', '   '])('falls back to the generic message for %j', (reason) => {
    expect(lockedMessage(reason)).toBe(ERROR_MESSAGES.LOCKED);
  });
});

describe('deviceLimitMessage', () => {
  it('names the maximum and the devices in the given order', () => {
    expect(deviceLimitMessage(2, ['Máy văn phòng', 'Laptop nhà'])).toBe(
      'Tài khoản đang dùng trên tối đa 2 máy: Máy văn phòng, Laptop nhà. Liên hệ người bán để gỡ bớt máy.',
    );
  });

  it('works with a single device', () => {
    expect(deviceLimitMessage(1, ['MacBook'])).toBe(
      'Tài khoản đang dùng trên tối đa 1 máy: MacBook. Liên hệ người bán để gỡ bớt máy.',
    );
  });
});
