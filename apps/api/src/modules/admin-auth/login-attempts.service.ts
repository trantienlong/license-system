import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/time/clock';

/** Số lần sai trong cửa sổ thì khóa tạm (FR-05, architecture mục 11). */
export const MAX_FAILED_LOGINS = 5;
export const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCK_MS = 15 * 60_000;
/** Map vượt số khóa này thì dọn các khóa đã hết hạn. */
export const LOGIN_ATTEMPTS_PRUNE_THRESHOLD = 10_000;

interface Attempts {
  /** Thời điểm (ms theo clock) các lần sai còn trong cửa sổ, tăng dần, tối đa 5 phần tử. */
  failures: number[];
  /** Hết khóa lúc này (ms theo clock); null khi chưa khóa. */
  lockedUntil: number | null;
}

/**
 * Đếm lần đăng nhập web admin sai theo khóa `username (trim, chữ thường) + IP client`, trong bộ
 * nhớ của api. Không ghi gì lên `AdminUser`, nên sai từ IP khác không khóa được tài khoản.
 * - Sai 5 lần trong 15 phút (cửa sổ trượt) thì khóa 15 phút tính từ lần sai thứ 5.
 * - Đăng nhập đúng thì `clear`. Hết khóa thì đếm lại từ đầu.
 * Không dùng storage của `@nestjs/throttler`: storage đó chỉ tăng được, không đọc hay xóa được.
 * Giả định chạy một instance api (architecture mục 1).
 */
@Injectable()
export class LoginAttemptsService {
  private readonly attempts = new Map<string, Attempts>();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Số khóa đang theo dõi (để kiểm tra việc dọn dẹp). */
  get size(): number {
    return this.attempts.size;
  }

  isLocked(username: string, ip: string): boolean {
    return this.current(attemptKey(username, ip), this.nowMs())?.lockedUntil != null;
  }

  registerFailure(username: string, ip: string): void {
    const now = this.nowMs();
    const key = attemptKey(username, ip);
    const entry = this.current(key, now) ?? { failures: [], lockedUntil: null };
    if (entry.lockedUntil !== null) {
      return;
    }

    entry.failures = [...entry.failures.filter((at) => now - at < FAILED_LOGIN_WINDOW_MS), now];
    if (entry.failures.length >= MAX_FAILED_LOGINS) {
      entry.failures = [];
      entry.lockedUntil = now + LOGIN_LOCK_MS;
    }
    this.attempts.set(key, entry);

    if (this.attempts.size > LOGIN_ATTEMPTS_PRUNE_THRESHOLD) {
      this.prune(now);
    }
  }

  clear(username: string, ip: string): void {
    this.attempts.delete(attemptKey(username, ip));
  }

  /** Bản ghi còn hiệu lực của khóa; khóa tạm đã hết hạn thì xóa và trả undefined. */
  private current(key: string, now: number): Attempts | undefined {
    const entry = this.attempts.get(key);
    if (entry?.lockedUntil != null && now >= entry.lockedUntil) {
      this.attempts.delete(key);
      return undefined;
    }
    return entry;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.attempts) {
      const locked = entry.lockedUntil !== null && now < entry.lockedUntil;
      const lastFailure = entry.failures.at(-1);
      const counting = lastFailure !== undefined && now - lastFailure < FAILED_LOGIN_WINDOW_MS;
      if (!locked && !counting) {
        this.attempts.delete(key);
      }
    }
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }
}

/** Khóa của Map. JSON tránh nhập nhằng khi username chứa ký tự phân cách. */
function attemptKey(username: string, ip: string): string {
  return JSON.stringify([username.trim().toLowerCase(), ip]);
}
