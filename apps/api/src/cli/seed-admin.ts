import { AuditAction, AuditEntityType } from '@license-system/shared';
import { buildAuditLogData } from '../common/audit/audit-record';
import { hashPassword } from '../common/auth/password';
import { AdminRole } from '../generated/prisma/client';
import type { CliDeps } from './run-cli';

export const SEED_ADMIN_FULL_NAME = 'Quản trị viên';
export const MIN_PASSWORD_LENGTH = 8;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

/**
 * Tạo Admin đầu tiên (NFR-10) từ SEED_ADMIN_USERNAME, SEED_ADMIN_PASSWORD, SEED_ADMIN_EMAIL.
 * Đã có bất kỳ ADMIN chưa xóa nào thì bỏ qua (chạy lại an toàn), kể cả khi username đã đổi.
 * Không bao giờ in mật khẩu. Tạo Admin và ghi nhật ký `ADMIN_SEED` (actor null, không có request)
 * trong cùng một transaction: lệnh lỗi thì không có dòng nhật ký nào.
 */
export async function seedAdmin({ prisma, env, out }: CliDeps): Promise<number> {
  const username = (env.SEED_ADMIN_USERNAME ?? '').trim().toLowerCase();
  const password = env.SEED_ADMIN_PASSWORD ?? '';
  const email = (env.SEED_ADMIN_EMAIL ?? '').trim() || null;

  const missing: string[] = [];
  if (!username) missing.push('SEED_ADMIN_USERNAME');
  if (!password.trim()) missing.push('SEED_ADMIN_PASSWORD');
  if (missing.length > 0) {
    out.error(`Thiếu biến môi trường: ${missing.join(', ')}. Đặt biến rồi chạy lại.`);
    return 1;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    out.error(`SEED_ADMIN_PASSWORD phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`);
    return 1;
  }

  const existing = await prisma.adminUser.findFirst({
    where: { role: AdminRole.ADMIN, deletedAt: null },
    select: { id: true },
  });
  if (existing) {
    out.log('Đã có tài khoản Admin, bỏ qua.');
    return 0;
  }

  const passwordHash = await hashPassword(password);
  try {
    await prisma.$transaction(async (tx) => {
      const { id, ...after } = await tx.adminUser.create({
        data: {
          username,
          passwordHash,
          fullName: SEED_ADMIN_FULL_NAME,
          email,
          role: AdminRole.ADMIN,
          mustChangePassword: false,
        },
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          role: true,
          mustChangePassword: true,
        },
      });
      await tx.auditLog.create({
        data: buildAuditLogData(
          {
            action: AuditAction.ADMIN_SEED,
            entityType: AuditEntityType.ADMIN_USER,
            entityId: id,
            after,
          },
          null,
        ),
      });
    });
  } catch (err) {
    // Index một phần AdminUser_username_active_key: username đang thuộc một nhân viên chưa xóa.
    if (isUniqueViolation(err)) {
      out.error(
        `Username ${username} đã được dùng bởi một tài khoản khác. Đổi SEED_ADMIN_USERNAME rồi chạy lại.`,
      );
      return 1;
    }
    throw err;
  }

  out.log(`Đã tạo Admin ${username}.`);
  return 0;
}
