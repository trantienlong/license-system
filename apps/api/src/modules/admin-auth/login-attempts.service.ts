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
  /** Số lượt đang kiểm mật khẩu (đã `begin`, chưa `end`), Story 7.2. */
  pending: number;
}

/** Kết quả của một lượt đã `begin`: sai thì đếm, đúng thì xóa bộ đếm, trung tính thì không làm gì. */
export type LoginOutcome = 'failure' | 'success' | 'neutral';

/**
 * Đếm lần đăng nhập web admin sai theo khóa `username (trim, chữ thường) + IP client`, trong bộ
 * nhớ của api. Không ghi gì lên `AdminUser`, nên sai từ IP khác không khóa được tài khoản.
 * - Sai 5 lần trong 15 phút (cửa sổ trượt) thì khóa 15 phút tính từ lần sai thứ 5.
 * - Đăng nhập đúng thì `clear`. Hết khóa thì đếm lại từ đầu.
 * - Web admin giữ chỗ lượt (`begin` / `end`, Story 7.2): lượt đang kiểm mật khẩu (Argon2 chậm) tính
 *   như một lần sai khi xét khóa, nên đăng nhập sai song song không vượt 5 lượt trả 401. Phần mềm
 *   (`ClientLoginAttempts`) đếm trước Argon2 bằng `registerFailure`, không dùng `begin`.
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

  /**
   * Giữ chỗ một lượt đăng nhập trước khi kiểm mật khẩu. Trả false (người gọi trả 423) khi đang khóa
   * tạm hoặc số lần sai trong cửa sổ cộng số lượt đang kiểm đã đủ `MAX_FAILED_LOGINS`; ngược lại
   * tăng `pending` và trả true. Mỗi lượt trả true phải gọi đúng một lần `end` (trong `finally`).
   * Chạy tuần tự (`pending` = 0) thì giống hệt `isLocked`.
   */
  begin(username: string, ip: string): boolean {
    const now = this.nowMs();
    const key = attemptKey(username, ip);
    const entry = this.current(key, now) ?? { failures: [], lockedUntil: null, pending: 0 };
    if (entry.lockedUntil !== null) {
      return false;
    }
    const recentFailures = entry.failures.filter((at) => now - at < FAILED_LOGIN_WINDOW_MS).length;
    if (recentFailures + entry.pending >= MAX_FAILED_LOGINS) {
      return false;
    }
    entry.pending += 1;
    this.attempts.set(key, entry);
    return true;
  }

  /**
   * Kết thúc lượt đã `begin`: bỏ chỗ giữ rồi đếm sai (`failure`), xóa bộ đếm (`success`) hoặc không
   * làm gì (`neutral`, ví dụ tài khoản bị tắt: không đếm, không xóa).
   */
  end(username: string, ip: string, outcome: LoginOutcome): void {
    const key = attemptKey(username, ip);
    const entry = this.attempts.get(key);
    if (entry && entry.pending > 0) {
      entry.pending -= 1;
    }
    switch (outcome) {
      case 'failure':
        this.registerFailure(username, ip);
        break;
      case 'success':
        this.clear(username, ip);
        break;
      case 'neutral':
        if (entry && isIdle(entry)) {
          this.attempts.delete(key);
        }
        break;
    }
  }

  registerFailure(username: string, ip: string): void {
    const now = this.nowMs();
    const key = attemptKey(username, ip);
    const entry = this.current(key, now) ?? { failures: [], lockedUntil: null, pending: 0 };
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

  /** Xóa bộ đếm và khóa tạm. Lượt khác đang kiểm (`pending`) vẫn được giữ chỗ. */
  clear(username: string, ip: string): void {
    const key = attemptKey(username, ip);
    const entry = this.attempts.get(key);
    if (entry && entry.pending > 0) {
      this.attempts.set(key, { failures: [], lockedUntil: null, pending: entry.pending });
    } else {
      this.attempts.delete(key);
    }
  }

  /**
   * Bản ghi còn hiệu lực của khóa; khóa tạm đã hết hạn thì xóa (còn lượt đang kiểm thì chỉ bỏ khóa
   * và lần sai) và trả undefined khi không còn gì.
   */
  private current(key: string, now: number): Attempts | undefined {
    const entry = this.attempts.get(key);
    if (entry?.lockedUntil != null && now >= entry.lockedUntil) {
      if (entry.pending > 0) {
        const reset = { failures: [], lockedUntil: null, pending: entry.pending };
        this.attempts.set(key, reset);
        return reset;
      }
      this.attempts.delete(key);
      return undefined;
    }
    return entry;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.attempts) {
      if (entry.pending > 0) {
        continue;
      }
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

/** Không khóa, không lần sai, không lượt đang kiểm: bỏ khỏi Map được. */
function isIdle(entry: Attempts): boolean {
  return entry.lockedUntil === null && entry.failures.length === 0 && entry.pending === 0;
}

/** Khóa của Map. JSON tránh nhập nhằng khi username chứa ký tự phân cách. */
function attemptKey(username: string, ip: string): string {
  return JSON.stringify([username.trim().toLowerCase(), ip]);
}
