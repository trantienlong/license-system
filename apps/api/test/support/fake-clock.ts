import type { Clock } from '../../src/common/time/clock';

/** Đồng hồ giả cho e2e: đứng yên cho tới khi gọi `advance`. Mặc định bắt đầu ở giờ thật. */
export class FakeClock implements Clock {
  private current: number;

  constructor(start: Date = new Date()) {
    this.current = start.getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current += ms;
  }
}
