import { Inject, Injectable } from '@nestjs/common';
import type { AdminUser, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CLOCK, type Clock } from '../time/clock';

/** Thời gian một bản ghi được dùng lại trước khi đọc lại DB (architecture mục 11). */
export const ADMIN_USER_CACHE_TTL_MS = 30_000;

const CACHED_FIELDS = {
  id: true,
  username: true,
  fullName: true,
  role: true,
  mustChangePassword: true,
  isActive: true,
  deletedAt: true,
} as const satisfies Prisma.AdminUserSelect;

export type CachedAdminUser = Pick<AdminUser, keyof typeof CACHED_FIELDS>;

interface Entry {
  user: CachedAdminUser;
  loadedAt: number;
}

/**
 * Cache trong bộ nhớ cho `JwtAdminGuard`: đổi vai trò, tắt hoặc xóa tài khoản có hiệu lực với
 * access token còn hạn trong tối đa 30 giây. Story đổi các trường này (đổi mật khẩu, tắt / xóa
 * nhân viên) gọi `invalidate(id)` để có hiệu lực ngay. Giả định chạy một instance api.
 */
@Injectable()
export class AdminUserCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** User theo id, kể cả đã tắt hoặc đã xóa mềm; null nếu không có bản ghi (không cache). */
  async get(id: string): Promise<CachedAdminUser | null> {
    const now = this.clock.now().getTime();
    const cached = this.entries.get(id);
    if (cached && now - cached.loadedAt < ADMIN_USER_CACHE_TTL_MS) {
      return cached.user;
    }

    const user = await this.prisma.adminUser.findUnique({ where: { id }, select: CACHED_FIELDS });
    if (user) {
      this.entries.set(id, { user, loadedAt: now });
    } else {
      this.entries.delete(id);
    }
    return user;
  }

  invalidate(id: string): void {
    this.entries.delete(id);
  }
}
