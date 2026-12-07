import { AuditAction, AuditEntityType } from '@license-system/shared';
import { buildAuditLogData } from '../common/audit/audit-record';
import { generateTempPassword, hashPassword } from '../common/auth/password';
import { AdminRole } from '../generated/prisma/client';
import type { CliDeps } from './run-cli';

/**
 * Đặt mật khẩu tạm cho một ADMIN chưa xóa (FR-04: Admin quên mật khẩu thì dùng CLI trên server).
 * Ghi hash mới, bật mustChangePassword, thu hồi mọi refresh token còn hiệu lực và ghi nhật ký
 * `ADMIN_PASSWORD_RESET` (actor null, không có request, không chứa mật khẩu) trong cùng một
 * transaction. In mật khẩu tạm đúng một lần; không đổi isActive.
 */
export async function resetAdminPassword(
  rawUsername: string,
  { prisma, out }: CliDeps,
): Promise<number> {
  const username = rawUsername.trim().toLowerCase();
  const admin = await prisma.adminUser.findFirst({
    where: { username, role: AdminRole.ADMIN, deletedAt: null },
    select: { id: true, username: true, mustChangePassword: true },
  });
  if (!admin) {
    out.error(`Không tìm thấy Admin ${username} (tài khoản phải có vai trò ADMIN và chưa bị xóa).`);
    return 1;
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  await prisma.$transaction([
    prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash, mustChangePassword: true },
    }),
    prisma.refreshToken.updateMany({
      where: { adminUserId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.auditLog.create({
      data: buildAuditLogData(
        {
          action: AuditAction.ADMIN_PASSWORD_RESET,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: admin.id,
          before: { mustChangePassword: admin.mustChangePassword },
          after: { mustChangePassword: true },
        },
        null,
      ),
    }),
  ]);

  out.log(`Mật khẩu tạm của ${admin.username}: ${tempPassword}`);
  out.log('Đăng nhập bằng mật khẩu tạm này, hệ thống sẽ yêu cầu đổi mật khẩu mới ngay.');
  return 0;
}
