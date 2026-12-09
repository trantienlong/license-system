import { hashPassword } from '../../src/common/auth/password';
import { type AdminUser, AdminRole } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

export const TEST_PASSWORD = 'mat-khau-dung-123';

export interface CreateAdminUserInput {
  username: string;
  password?: string;
  role?: AdminRole;
  fullName?: string;
  /** Email nhận link đặt lại mật khẩu (Story 1.7). Mặc định không có. */
  email?: string | null;
  isActive?: boolean;
  deletedAt?: Date | null;
  mustChangePassword?: boolean;
}

/** Tạo `AdminUser` có mật khẩu đã băm Argon2id (mặc định `TEST_PASSWORD`, vai trò STAFF). */
export async function createAdminUser(
  prisma: PrismaService,
  {
    username,
    password = TEST_PASSWORD,
    role = AdminRole.STAFF,
    fullName = `Người dùng ${username}`,
    email = null,
    isActive = true,
    deletedAt = null,
    mustChangePassword = false,
  }: CreateAdminUserInput,
): Promise<AdminUser> {
  return prisma.adminUser.create({
    data: {
      username,
      passwordHash: await hashPassword(password),
      fullName,
      email,
      role,
      isActive,
      deletedAt,
      mustChangePassword,
    },
  });
}
