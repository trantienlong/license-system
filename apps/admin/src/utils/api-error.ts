import {
  ERROR_MESSAGES,
  type ApiErrorBody,
  type ErrorCode,
  type ValidationFieldError,
} from '@license-system/shared';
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

function isFieldError(value: unknown): value is ValidationFieldError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { field, message } = value as Record<string, unknown>;
  return typeof field === 'string' && typeof message === 'string';
}

/**
 * Các trường sai trong `details.fields` của lỗi API (`VALIDATION_ERROR`), để gắn lỗi vào ô của
 * form. Rỗng khi lỗi không có danh sách này; phần tử sai dạng bị bỏ qua.
 */
export function apiFieldErrors(err: unknown): ValidationFieldError[] {
  const details: unknown = errorBody(err)?.details;
  if (typeof details !== 'object' || details === null) {
    return [];
  }
  const fields: unknown = (details as { fields?: unknown }).fields;
  return Array.isArray(fields) ? fields.filter(isFieldError) : [];
}

/** `details` của lỗi API (object). Rỗng khi lỗi không có body chuẩn hoặc `details` sai dạng. */
export function apiErrorDetails(err: unknown): Record<string, unknown> {
  const details: unknown = errorBody(err)?.details;
  return typeof details === 'object' && details !== null && !Array.isArray(details)
    ? (details as Record<string, unknown>)
    : {};
}
