import { ERROR_MESSAGES, type ApiErrorBody, type ErrorCode } from '@license-system/shared';
import axios from 'axios';

export const NETWORK_ERROR_MESSAGE = 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.';

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_MESSAGES, value);
}

function errorBody(err: unknown): Partial<ApiErrorBody['error']> | undefined {
  if (!axios.isAxiosError(err)) {
    return undefined;
  }
  const data: unknown = err.response?.data;
  if (typeof data !== 'object' || data === null || !('error' in data)) {
    return undefined;
  }
  const body: unknown = data.error;
  return typeof body === 'object' && body !== null
    ? (body as Partial<ApiErrorBody['error']>)
    : undefined;
}

/** Mã lỗi trong body `{ error: { code } }` của API. `null` khi không có hoặc mã lạ. */
export function apiErrorCode(err: unknown): ErrorCode | null {
  const code = errorBody(err)?.code;
  return isErrorCode(code) ? code : null;
}

/**
 * Thông điệp tiếng Việt cho người dùng: theo `code` (`ERROR_MESSAGES`), không có thì lấy
 * `error.message` của server, không có response thì báo lỗi mạng, còn lại là lỗi hệ thống.
 */
export function apiErrorMessage(err: unknown): string {
  const code = apiErrorCode(err);
  if (code) {
    return ERROR_MESSAGES[code];
  }
  const message = errorBody(err)?.message;
  if (typeof message === 'string' && message.trim() !== '') {
    return message;
  }
  if (axios.isAxiosError(err) && !err.response) {
    return NETWORK_ERROR_MESSAGE;
  }
  return ERROR_MESSAGES.INTERNAL_ERROR;
}
