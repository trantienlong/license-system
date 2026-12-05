import { HttpException } from '@nestjs/common';
import { ERROR_MESSAGES, type ErrorCode } from '@license-system/shared';

/**
 * Lỗi nghiệp vụ có mã. `AllExceptionsFilter` trả nguyên `status`, `code`, `details` và `message`
 * (mặc định `ERROR_MESSAGES[code]`). `message` hiển thị cho người dùng nên phải là tiếng Việt.
 */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: ErrorCode,
    details: Record<string, unknown> = {},
    message: string = ERROR_MESSAGES[code],
  ) {
    super(message, status);
    this.name = 'AppException';
    this.code = code;
    this.details = details;
  }
}
