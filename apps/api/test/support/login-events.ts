import type { LoginEvent, LoginResult } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

export interface CreateLoginEventInput {
  /** null / không có: lượt không xác định được khách (sai username). */
  customerId?: string | null;
  /** Mặc định `khach-login-<n>`. */
  usernameAttempted?: string;
  result: LoginResult;
  /** Mã lỗi khi thất bại; mặc định null. */
  reason?: string | null;
  createdAt: Date;
  /** Mặc định `203.0.113.10`. */
  ip?: string | null;
  /** Mặc định `Máy test`. */
  deviceName?: string | null;
  /** Mặc định `macOS 15`. */
  os?: string | null;
  /** Mặc định `1.2.0`. */
  appVersion?: string | null;
}

let sequence = 0;

/**
 * Tạo `LoginEvent` thẳng qua Prisma (cách ghi thật thuộc đăng nhập phần mềm, Story 3.2), cho e2e
 * của thống kê đăng nhập (Story 6.6). Ghi đè được mọi cột của một lượt.
 */
export function createLoginEvent(
  prisma: PrismaService,
  {
    customerId = null,
    usernameAttempted,
    result,
    reason = null,
    createdAt,
    ip = '203.0.113.10',
    deviceName = 'Máy test',
    os = 'macOS 15',
    appVersion = '1.2.0',
  }: CreateLoginEventInput,
): Promise<LoginEvent> {
  sequence += 1;
  return prisma.loginEvent.create({
    data: {
      customerId,
      usernameAttempted: usernameAttempted ?? `khach-login-${sequence}`,
      result,
      reason,
      createdAt,
      ip,
      deviceName,
      os,
      appVersion,
    },
  });
}
