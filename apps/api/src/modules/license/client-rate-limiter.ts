import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/time/clock';

/** Check và heartbeat gộp lại: tối đa 30 lần trong 60 giây trượt cho mỗi phiên (FR-76, mục 11). */
export const CLIENT_RATE_LIMIT = 30;
export const CLIENT_RATE_WINDOW_MS = 60_000;
/** Map vượt số khóa này thì dọn các phiên không còn lần nào trong cửa sổ. */
export const CLIENT_RATE_PRUNE_THRESHOLD = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  /** Số giây (làm tròn lên, ít nhất 1) tới khi có lại suất; 0 khi được phép. */
  retryAfterSec: number;
}

/**
 * Giới hạn tần suất theo `sessionId` trong bộ nhớ của api, theo `CLOCK` (e2e tua giờ được). Lần bị
 * chặn không được tính. Không dùng storage của `@nestjs/throttler`: module đó không `@Global`, phải
 * `forRoot` thêm một lần, và đếm theo giờ thật. Giả định một instance api (architecture mục 1).
 */
@Injectable()
export class ClientRateLimiter {
  /** Thời điểm (ms theo clock) các lần được phép còn trong cửa sổ, tăng dần. */
  private readonly hits = new Map<string, number[]>();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Số phiên đang theo dõi (để kiểm tra việc dọn dẹp). */
  get size(): number {
    return this.hits.size;
  }

  hit(sessionId: string): RateLimitResult {
    const now = this.clock.now().getTime();
    const recent = (this.hits.get(sessionId) ?? []).filter(
      (at) => now - at < CLIENT_RATE_WINDOW_MS,
    );
    if (recent.length >= CLIENT_RATE_LIMIT) {
      this.hits.set(sessionId, recent);
      const retryAfterMs = recent[0]! + CLIENT_RATE_WINDOW_MS - now;
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }

    recent.push(now);
    this.hits.set(sessionId, recent);
    if (this.hits.size > CLIENT_RATE_PRUNE_THRESHOLD) {
      this.prune(now);
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  private prune(now: number): void {
    for (const [sessionId, times] of this.hits) {
      const last = times.at(-1);
      if (last === undefined || now - last >= CLIENT_RATE_WINDOW_MS) {
        this.hits.delete(sessionId);
      }
    }
  }
}
