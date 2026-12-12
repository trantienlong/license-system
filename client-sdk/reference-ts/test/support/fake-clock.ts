import type { Timers } from '../../src/types.ts';

interface PendingTimer {
  id: number;
  /** Thời điểm đến hạn theo đồng hồ đơn điệu. */
  due: number;
  delay: number;
  callback: () => void;
}

/** Chờ mọi microtask và callback I/O đang chờ chạy xong (vài vòng `setImmediate` thật). */
export async function flush(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/**
 * Đồng hồ giả gộp đồng hồ hệ thống (`now`), đồng hồ đơn điệu (`monotonicNow`) và bộ hẹn giờ
 * (`timers`, đến hạn theo đồng hồ đơn điệu). `advance(ms)` tua cả hai đồng hồ, chạy lần lượt các
 * timer đến hạn (mỗi timer xong thì chờ microtask), `setWall(ms)` chỉ đổi đồng hồ hệ thống (giả lập
 * người dùng chỉnh giờ).
 */
export class FakeClock {
  #wall: number;
  #mono: number;
  #nextId = 1;
  readonly #timers = new Map<number, PendingTimer>();

  constructor(options: { wall: number; mono?: number }) {
    this.#wall = options.wall;
    this.#mono = options.mono ?? 1_000_000;
  }

  readonly now = (): number => this.#wall;

  readonly monotonicNow = (): number => this.#mono;

  readonly timers: Timers = {
    setTimeout: (callback, ms) => {
      const id = this.#nextId;
      this.#nextId += 1;
      this.#timers.set(id, { id, due: this.#mono + ms, delay: ms, callback });
      return id;
    },
    clearTimeout: (handle) => {
      this.#timers.delete(handle as number);
    },
  };

  /** Các timer đang chờ, sớm nhất trước: `delay` lúc hẹn và thời gian còn lại. */
  pending(): { delay: number; remaining: number }[] {
    return [...this.#timers.values()]
      .sort((a, b) => a.due - b.due || a.id - b.id)
      .map((timer) => ({ delay: timer.delay, remaining: timer.due - this.#mono }));
  }

  /** Đặt lại đồng hồ hệ thống (giờ lùi / giờ tiến), đồng hồ đơn điệu không đổi. */
  setWall(ms: number): void {
    this.#wall = ms;
  }

  setMono(ms: number): void {
    this.#mono = ms;
  }

  /** Tua `ms`: cả hai đồng hồ tiến cùng nhịp, timer đến hạn chạy theo thứ tự. */
  async advance(ms: number): Promise<void> {
    const target = this.#mono + ms;
    for (;;) {
      const next = [...this.#timers.values()]
        .filter((timer) => timer.due <= target)
        .sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (next === undefined) {
        break;
      }
      this.#wall += next.due - this.#mono;
      this.#mono = next.due;
      this.#timers.delete(next.id);
      next.callback();
      await flush();
    }
    this.#wall += target - this.#mono;
    this.#mono = target;
    await flush();
  }
}
