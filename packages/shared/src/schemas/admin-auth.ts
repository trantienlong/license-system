import { z } from 'zod';
import type { AdminRole } from '../enums';

export const ADMIN_USERNAME_MAX_LENGTH = 100;
export const ADMIN_PASSWORD_MAX_LENGTH = 256;
/** Độ dài tối thiểu của mật khẩu mới (đổi mật khẩu, đặt lại mật khẩu qua email). */
export const ADMIN_PASSWORD_MIN_LENGTH = 8;
/** Link đặt lại mật khẩu (Story 1.7) hết hạn sau số phút này, tính từ lúc gửi yêu cầu. */
export const PASSWORD_RESET_TTL_MINUTES = 30;
/** Độ dài tối đa của token đặt lại mật khẩu nhận từ URL (token thật: 43 ký tự base64url). */
export const RESET_TOKEN_MAX_LENGTH = 128;

/** Tên đăng nhập web admin: trim, đổi chữ thường, rồi mới kiểm tra độ dài. */
const adminUsernameSchema = z.string().trim().toLowerCase().min(1).max(ADMIN_USERNAME_MAX_LENGTH);

/**
 * Mật khẩu mới của người dùng web admin (đổi mật khẩu, đặt lại mật khẩu qua email): 8 đến 256 ký
 * tự, không trim.
 */
export const adminNewPasswordSchema = z
  .string()
  .min(ADMIN_PASSWORD_MIN_LENGTH, {
    error: `Mật khẩu mới phải có ít nhất ${ADMIN_PASSWORD_MIN_LENGTH} ký tự.`,
  })
  .max(ADMIN_PASSWORD_MAX_LENGTH);

/**
 * Body của `POST /api/admin/auth/login`, dùng chung cho form đăng nhập (Story 1.5).
 * `username` được trim và đổi chữ thường trước khi kiểm tra độ dài; `password` giữ nguyên.
 */
export const adminLoginSchema = z.object({
  username: adminUsernameSchema,
  password: z.string().min(1).max(ADMIN_PASSWORD_MAX_LENGTH),
});
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

/**
 * Body của `POST /api/admin/auth/change-password`, dùng chung cho form đổi mật khẩu. Không trim
 * mật khẩu. Mật khẩu mới trùng mật khẩu hiện tại thì lỗi gắn vào trường `newPassword`.
 */
export const adminChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(ADMIN_PASSWORD_MAX_LENGTH),
    newPassword: adminNewPasswordSchema,
  })
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ['newPassword'],
    error: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
  });
export type AdminChangePasswordInput = z.infer<typeof adminChangePasswordSchema>;

/**
 * Body của `POST /api/admin/auth/forgot-password` (công khai), dùng chung cho form Quên mật khẩu.
 * Cùng quy tắc username với đăng nhập (trim, chữ thường).
 */
export const adminForgotPasswordSchema = z.object({
  username: adminUsernameSchema,
});
export type AdminForgotPasswordInput = z.infer<typeof adminForgotPasswordSchema>;

/**
 * Body của `POST /api/admin/auth/reset-password` (công khai), dùng chung cho form Đặt lại mật khẩu.
 * `token` lấy từ link trong email, giữ nguyên (không trim).
 */
export const adminResetPasswordSchema = z.object({
  token: z.string().min(1).max(RESET_TOKEN_MAX_LENGTH),
  newPassword: adminNewPasswordSchema,
});
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;

/**
 * `GET /api/admin/auth/forgot-password/status` (công khai): `enabled` là true khi SMTP đã cấu hình,
 * để trang đăng nhập hiện link "Quên mật khẩu?". Không có trường nào khác về SMTP.
 */
export interface ForgotPasswordStatus {
  enabled: boolean;
}

/** Phản hồi của login và refresh. Refresh token chỉ nằm trong cookie, không có trong body. */
export interface AdminTokenResponse {
  accessToken: string;
  /** Số giây access token còn sống tính từ lúc cấp. */
  expiresIn: number;
}

/** Người dùng web admin đang đăng nhập (`GET /api/admin/auth/me`, `@CurrentUser()`). */
export interface AdminMe {
  id: string;
  username: string;
  fullName: string;
  role: AdminRole;
  mustChangePassword: boolean;
}
