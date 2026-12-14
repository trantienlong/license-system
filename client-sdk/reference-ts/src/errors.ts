import type { ClientDeviceSummary } from './types.ts';

/**
 * Mã lỗi do chính thư viện sinh (không đến từ server):
 * - `NETWORK`: không gọi được server (lỗi mạng, hết thời gian chờ, 5xx không đọc được body).
 * - `INVALID_RESPONSE`: server trả phản hồi không tin được (envelope không xác minh được, body hỏng,
 *   mã HTTP không như giao thức).
 * - `NOT_LOGGED_IN`: gọi hàm cần phiên khi store chưa có token (không gửi request).
 * Mã còn lại là `error.code` của server (architecture 8.5), ví dụ `INVALID_CREDENTIALS`.
 */
export const CLIENT_ERROR_CODE = {
  NETWORK: 'NETWORK',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
  NOT_LOGGED_IN: 'NOT_LOGGED_IN',
} as const;

/** Thông điệp tiếng Việt của mã lỗi do thư viện sinh. */
export const CLIENT_ERROR_MESSAGE: Record<keyof typeof CLIENT_ERROR_CODE, string> = {
  NETWORK: 'Không kết nối được máy chủ bản quyền.',
  INVALID_RESPONSE: 'Phản hồi từ máy chủ bản quyền không hợp lệ.',
  NOT_LOGGED_IN: 'Chưa đăng nhập.',
};

export interface LicenseClientErrorInit {
  code: string;
  message: string;
  /** Mã HTTP, `null` khi không có phản hồi (lỗi mạng, chưa đăng nhập). */
  status: number | null;
  details?: Record<string, unknown>;
  devices?: ClientDeviceSummary[];
  reason?: string | null;
}

/**
 * Lỗi của `LicenseClient`. `devices` (lỗi `DEVICE_LIMIT`) và `reason` (lỗi `LOCKED`) chỉ có khi
 * envelope trong `details.envelope` đã xác minh được (chữ ký, nonce của request, dấu vân tay) và
 * `status` của envelope bằng mã lỗi.
 */
export class LicenseClientError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly details: Record<string, unknown>;
  readonly devices?: ClientDeviceSummary[];
  readonly reason?: string | null;

  constructor(init: LicenseClientErrorInit) {
    super(init.message);
    this.name = 'LicenseClientError';
    this.code = init.code;
    this.status = init.status;
    this.details = init.details ?? {};
    if (init.devices !== undefined) {
      this.devices = init.devices;
    }
    if (init.reason !== undefined) {
      this.reason = init.reason;
    }
  }
}

/** Lỗi do thư viện sinh, thông điệp theo `CLIENT_ERROR_MESSAGE`. */
export function clientError(
  code: keyof typeof CLIENT_ERROR_CODE,
  status: number | null = null,
): LicenseClientError {
  return new LicenseClientError({ code, message: CLIENT_ERROR_MESSAGE[code], status });
}
