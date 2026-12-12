import { z } from 'zod';

/**
 * Header và body của Client API cần phiên (Story 3.3, architecture 7.2, 8.4). Story 3.2 dùng lại
 * `fingerprintSchema`, `appVersionSchema` cho body login và `CLIENT_NONCE_PATTERN` cho `nonce`.
 */

/** Tên header phần mềm gửi kèm mọi request cần phiên (cũng là `field` của lỗi 400). */
export const CLIENT_HEADER = {
  FINGERPRINT: 'X-Device-Fingerprint',
  APP_VERSION: 'X-App-Version',
} as const;

/** Dấu vân tay thiết bị đã băm phía client: hex chữ thường đúng 64 ký tự (sha256). */
export const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;
export const FINGERPRINT_MESSAGE = 'Mã thiết bị phải là chuỗi hex chữ thường 64 ký tự.';

export const fingerprintSchema = z
  .string({ error: FINGERPRINT_MESSAGE })
  .regex(FINGERPRINT_PATTERN, { error: FINGERPRINT_MESSAGE });

/** Semantic Versioning 2.0.0, regex đề xuất của semver.org (không nhận tiền tố `v`, số 0 đứng đầu). */
export const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
export const APP_VERSION_MAX_LENGTH = 64;
export const APP_VERSION_MESSAGE = 'Phiên bản phần mềm phải theo dạng semver, ví dụ 1.2.0.';
export const APP_VERSION_TOO_LONG_MESSAGE = `Phiên bản phần mềm tối đa ${APP_VERSION_MAX_LENGTH} ký tự.`;

/**
 * Phần major, minor, patch không lớn hơn `Number.MAX_SAFE_INTEGER`: gói `semver` của api ném lỗi với
 * số lớn hơn (check, heartbeat sẽ thành 500), nên chặn ở đây thành 400 (Story 3.4). Chỉ gọi sau khi
 * chuỗi đã khớp `SEMVER_PATTERN`.
 */
function hasSafeCoreNumbers(version: string): boolean {
  const core = version.split(/[-+]/, 1)[0] ?? '';
  return core.split('.').every((part) => Number(part) <= Number.MAX_SAFE_INTEGER);
}

/**
 * Số phiên bản semver (header `X-App-Version`, body login, số phiên bản Admin nhập ở Story 3.4):
 * tối đa `APP_VERSION_MAX_LENGTH` ký tự, đúng `SEMVER_PATTERN`, phần số không vượt
 * `Number.MAX_SAFE_INTEGER`. Mọi lỗi định dạng báo một câu `APP_VERSION_MESSAGE`.
 */
export const appVersionSchema = z
  .string({ error: APP_VERSION_MESSAGE })
  .max(APP_VERSION_MAX_LENGTH, { error: APP_VERSION_TOO_LONG_MESSAGE, abort: true })
  .regex(SEMVER_PATTERN, { error: APP_VERSION_MESSAGE, abort: true })
  .refine(hasSafeCoreNumbers, { error: APP_VERSION_MESSAGE });

/**
 * `nonce` client sinh cho mỗi request: base64url không padding của đúng 16 byte ngẫu nhiên, tức 22
 * ký tự; ký tự cuối chỉ mang 2 bit nên thuộc `[AQgw]`. Server chỉ lặp lại trong payload, không lưu.
 */
export const CLIENT_NONCE_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/;
export const CLIENT_NONCE_MESSAGE = 'Nonce phải là base64url của 16 byte (22 ký tự).';

export const clientNonceSchema = z
  .string({ error: CLIENT_NONCE_MESSAGE })
  .regex(CLIENT_NONCE_PATTERN, { error: CLIENT_NONCE_MESSAGE });

/** Body của `POST /api/client/license/check` và `/heartbeat`. */
export const licenseCheckSchema = z.object({ nonce: clientNonceSchema });
export type LicenseCheckInput = z.input<typeof licenseCheckSchema>;
export type LicenseCheck = z.output<typeof licenseCheckSchema>;
