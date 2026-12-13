import { Inject, Injectable } from '@nestjs/common';
import { AdminRole, type DashboardSummary } from '@license-system/shared';
import type { ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';

/** Thời gian phần thẻ và biểu đồ của Dashboard được dùng lại trước khi tính lại (architecture 10). */
export const DASHBOARD_CACHE_TTL_MS = 60_000;

/**
 * Khóa cache của người gọi (architecture 10, architect-review 3.2): ADMIN dùng chung theo bộ lọc
 * (`ADMIN:all` hoặc `ADMIN:{staffId}`); mọi vai trò khác luôn là `STAFF:{user.id}`, `staffId` bị bỏ qua
 * (fail closed như `CustomerScopeService`), nên nhân viên không bao giờ đọc được số của người khác qua
 * cache. `staffId` đã qua `z.uuid().toLowerCase()`: cùng một người luôn cùng một khóa.
 */
export function dashboardCacheKey(user: ScopeUser, staffId?: string): string {
  return user.role === AdminRole.ADMIN ? `ADMIN:${staffId ?? 'all'}` : `STAFF:${user.id}`;
}

interface Entry {
  value: DashboardSummary;
  storedAt: number;
}

/** Đóng băng `value` và mọi object, mảng bên trong: giá trị cache không bị sửa sau khi lưu. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) {
      deepFreeze(item);
    }
  }
  return value;
}

/**
 * Cache trong bộ nhớ của phần thẻ và biểu đồ Dashboard (Story 6.2), một instance api (ADR-10, không
 * Redis). Hạn đo bằng `CLOCK` (e2e dùng `FakeClock`): trúng khi `now − storedAt < 60 000 ms`. Giá trị
 * được đóng băng khi lưu. `set` dọn các mục đã hết hạn, để khóa `staffId` tùy ý của ADMIN không làm
 * Map lớn mãi.
 */
@Injectable()
export class DashboardCache {
  private readonly entries = new Map<string, Entry>();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Giá trị còn hạn của `key`; hết hạn hoặc chưa có thì `undefined`. */
  get(key: string): DashboardSummary | undefined {
    const entry = this.entries.get(key);
    if (entry && this.clock.now().getTime() - entry.storedAt < DASHBOARD_CACHE_TTL_MS) {
      return entry.value;
    }
    return undefined;
  }

  /** Lưu `value` cho `key` từ bây giờ (đóng băng `value`), sau khi bỏ mọi mục đã hết hạn. */
  set(key: string, value: DashboardSummary): void {
    const now = this.clock.now().getTime();
    for (const [storedKey, entry] of this.entries) {
      if (now - entry.storedAt >= DASHBOARD_CACHE_TTL_MS) {
        this.entries.delete(storedKey);
      }
    }
    this.entries.set(key, { value: deepFreeze(value), storedAt: now });
  }

  /** Số mục đang giữ (kể cả mục đã hết hạn chưa được dọn). */
  get size(): number {
    return this.entries.size;
  }
}
