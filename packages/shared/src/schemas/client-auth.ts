import { z } from 'zod';
import type { LicenseEnvelope } from '../license-status';
import { ADMIN_PASSWORD_MAX_LENGTH, ADMIN_USERNAME_MAX_LENGTH } from './admin-auth';
import { appVersionSchema, clientNonceSchema, fingerprintSchema } from './client-license';
import { customerPasswordSchema } from './customers';
import { trimmedText } from './fields';

/** Độ dài tối đa của tên máy và hệ điều hành phần mềm gửi khi đăng nhập (Story 3.2). */
export const CLIENT_DEVICE_NAME_MAX_LENGTH = 100;
export const CLIENT_OS_MAX_LENGTH = 100;

/**
 * Body của `POST /api/client/auth/login` (architecture 7.2, 7.3; Story 3.2). Sai thì 400
 * `VALIDATION_ERROR` và không ghi `LoginEvent` (request chưa phải một lần đăng nhập).
 * - `username`: trim, đổi chữ thường rồi mới kiểm độ dài; không kiểm `USERNAME_PATTERN`, vì username
 *   lạ là `INVALID_CREDENTIALS` có `LoginEvent`.
 * - `password`: giữ nguyên, không trim.
 * - `fingerprint`: hex chữ thường 64 ký tự, lưu nguyên (8.4). `appVersion`: semver. `nonce`: base64url
 *   của 16 byte.
 * - `deviceName`: trim, 1–100 ký tự. `os`: trim, 0–100 ký tự (`''` lưu `null`).
 */
export const clientLoginSchema = z.object({
  username: z
    .string({ error: 'Nhập tên đăng nhập.' })
    .trim()
    .toLowerCase()
    .min(1, { error: 'Nhập tên đăng nhập.' })
    .max(ADMIN_USERNAME_MAX_LENGTH, {
      error: `Tên đăng nhập tối đa ${ADMIN_USERNAME_MAX_LENGTH} ký tự.`,
    }),
  password: z
    .string({ error: 'Nhập mật khẩu.' })
    .min(1, { error: 'Nhập mật khẩu.' })
    .max(ADMIN_PASSWORD_MAX_LENGTH, {
      error: `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
    }),
  fingerprint: fingerprintSchema,
  deviceName: z
    .string({ error: 'Nhập tên máy.' })
    .trim()
    .min(1, { error: 'Nhập tên máy.' })
    .max(CLIENT_DEVICE_NAME_MAX_LENGTH, {
      error: `Tên máy tối đa ${CLIENT_DEVICE_NAME_MAX_LENGTH} ký tự.`,
    }),
  os: trimmedText('Hệ điều hành', CLIENT_OS_MAX_LENGTH),
  appVersion: appVersionSchema,
  nonce: clientNonceSchema,
});
export type ClientLoginInput = z.infer<typeof clientLoginSchema>;

/** Phản hồi 200 của `POST /api/client/auth/login`. `sessionToken`: 32 byte ngẫu nhiên base64url. */
export interface ClientLoginResponse {
  sessionToken: string;
  mustChangePassword: boolean;
  envelope: LicenseEnvelope;
}

/**
 * Một máy đang dùng (chưa thu hồi) trong `details.devices` của lỗi 403 `DEVICE_LIMIT`, mới dùng
 * gần nhất trước. `lastSeenAt` là chuỗi ISO-8601 UTC.
 */
export interface ClientDeviceSummary {
  name: string;
  lastSeenAt: string;
}

/**
 * Lỗi ở trường `currentPassword` của `POST /api/client/auth/change-password` khi khách không bị buộc
 * đổi mà thiếu mật khẩu hiện tại (thiếu khóa hoặc `''`, Story 3.6), và khi gửi giá trị không phải
 * chuỗi.
 */
export const CURRENT_PASSWORD_REQUIRED_MESSAGE = 'Nhập mật khẩu hiện tại.';

/**
 * Lỗi ở trường `newPassword` của `POST /api/client/auth/change-password` khi mật khẩu mới trùng mật
 * khẩu đang dùng (kể cả mật khẩu tạm khi bị buộc đổi), cùng câu với web admin (Story 1.6).
 */
export const NEW_PASSWORD_SAME_MESSAGE = 'Mật khẩu mới phải khác mật khẩu hiện tại.';

/**
 * Body của `POST /api/client/auth/change-password` (architecture 7.2; Story 3.6, FR-73, UX 4.8):
 * `{ currentPassword?, newPassword }`. Không trim mật khẩu.
 * - `currentPassword`: tùy chọn ở schema, tối đa `ADMIN_PASSWORD_MAX_LENGTH` ký tự. Bắt buộc hay
 *   không tùy cờ `mustChangePassword` của khách nên service kiểm: khách không bị buộc đổi mà thiếu
 *   hoặc `''` thì 400 `VALIDATION_ERROR` ở `currentPassword` (`CURRENT_PASSWORD_REQUIRED_MESSAGE`);
 *   khách bị buộc đổi thì bỏ qua trường này.
 * - `newPassword`: như mật khẩu khách khi tạo (`customerPasswordSchema`, 8 đến 256 ký tự). Trùng mật
 *   khẩu đang dùng thì service trả 400 `VALIDATION_ERROR` ở `newPassword`
 *   (`NEW_PASSWORD_SAME_MESSAGE`).
 */
export const clientChangePasswordSchema = z.object({
  currentPassword: z
    .string({ error: CURRENT_PASSWORD_REQUIRED_MESSAGE })
    .max(ADMIN_PASSWORD_MAX_LENGTH, {
      error: `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
    })
    .optional(),
  newPassword: customerPasswordSchema,
});
export type ClientChangePasswordInput = z.infer<typeof clientChangePasswordSchema>;
