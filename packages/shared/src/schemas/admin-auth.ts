import { z } from 'zod';
import type { AdminRole } from '../enums';

export const ADMIN_USERNAME_MAX_LENGTH = 100;
export const ADMIN_PASSWORD_MAX_LENGTH = 256;
/** Độ dài tối thiểu của mật khẩu mới (đổi mật khẩu; Story 1.7 đặt lại mật khẩu dùng lại). */
export const ADMIN_PASSWORD_MIN_LENGTH = 8;

/**
 * Body của `POST /api/admin/auth/login`, dùng chung cho form đăng nhập (Story 1.5).
 * `username` được trim và đổi chữ thường trước khi kiểm tra độ dài; `password` giữ nguyên.
 */
export const adminLoginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(ADMIN_USERNAME_MAX_LENGTH),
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
    newPassword: z
      .string()
      .min(ADMIN_PASSWORD_MIN_LENGTH, {
        error: `Mật khẩu mới phải có ít nhất ${ADMIN_PASSWORD_MIN_LENGTH} ký tự.`,
      })
      .max(ADMIN_PASSWORD_MAX_LENGTH),
  })
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ['newPassword'],
    error: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
  });
export type AdminChangePasswordInput = z.infer<typeof adminChangePasswordSchema>;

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
