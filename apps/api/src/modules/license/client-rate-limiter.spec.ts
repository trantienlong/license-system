import type { ExecutionContext } from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import type { ClientRequest, ClientSessionContext } from '../../common/auth/client-request';
import { AppException } from '../../common/errors/app.exception';
import type { Clock } from '../../common/time/clock';
import { ClientRateLimitGuard } from './client-rate-limit.guard';
import {
  CLIENT_RATE_LIMIT,
  CLIENT_RATE_PRUNE_THRESHOLD,
  CLIENT_RATE_WINDOW_MS,
  ClientRateLimiter,
} from './client-rate-limiter';

class TestClock implements Clock {
  constructor(private ms = Date.UTC(2026, 11, 10, 5, 0, 0)) {}
  now(): Date {
    return new Date(this.ms);
  }
  advance(ms: number): void {
    this.ms += ms;
  }
}

function hitMany(limiter: ClientRateLimiter, sessionId: string, times: number): boolean[] {
  return Array.from({ length: times }, () => limiter.hit(sessionId).allowed);
}

describe('ClientRateLimiter', () => {
  it('allows 30 hits in a minute and blocks the 31st', () => {
    const limiter = new ClientRateLimiter(new TestClock());

    expect(CLIENT_RATE_LIMIT).toBe(30);
    expect(CLIENT_RATE_WINDOW_MS).toBe(60_000);
    expect(hitMany(limiter, 'p', 30)).toEqual(Array(30).fill(true));
    expect(limiter.hit('p')).toEqual({ allowed: false, retryAfterSec: 60 });
  });

  it('counts each session separately', () => {
    const limiter = new ClientRateLimiter(new TestClock());
    hitMany(limiter, 'p', 30);

    expect(limiter.hit('p').allowed).toBe(false);
    expect(limiter.hit('q')).toEqual({ allowed: true, retryAfterSec: 0 });
  });

  it('slides the window: a slot frees up 60 s after the oldest allowed hit', () => {
    const clock = new TestClock();
    const limiter = new ClientRateLimiter(clock);
    limiter.hit('p'); // t = 0
    clock.advance(20_000);
    hitMany(limiter, 'p', 29); // t = 20 s

    clock.advance(30_500); // t = 50.5 s
    expect(limiter.hit('p')).toEqual({ allowed: false, retryAfterSec: 10 });

    clock.advance(9_499); // t = 59.999 s
    expect(limiter.hit('p')).toEqual({ allowed: false, retryAfterSec: 1 });

    clock.advance(1); // t = 60 s: hit đầu tiên rời cửa sổ
    expect(limiter.hit('p').allowed).toBe(true);
    expect(limiter.hit('p').allowed).toBe(false);
  });

  it('does not count blocked hits', () => {
    const clock = new TestClock();
    const limiter = new ClientRateLimiter(clock);
    hitMany(limiter, 'p', 30);
    clock.advance(30_000);
    expect(hitMany(limiter, 'p', 100)).toEqual(Array(100).fill(false));

    clock.advance(30_000); // 60 s sau 30 lần đầu: nếu lần bị chặn được tính thì vẫn bị chặn
    expect(hitMany(limiter, 'p', 30)).toEqual(Array(30).fill(true));
    expect(limiter.hit('p').allowed).toBe(false);
  });

  it('allows the session again 61 s after it was blocked', () => {
    const clock = new TestClock();
    const limiter = new ClientRateLimiter(clock);
    hitMany(limiter, 'p', 31);

    clock.advance(61_000);
    expect(limiter.hit('p')).toEqual({ allowed: true, retryAfterSec: 0 });
  });

  it(`prunes sessions with no hit in the window once it tracks more than ${CLIENT_RATE_PRUNE_THRESHOLD}`, () => {
    const clock = new TestClock();
    const limiter = new ClientRateLimiter(clock);
    for (let i = 0; i < CLIENT_RATE_PRUNE_THRESHOLD; i++) {
      limiter.hit(`old-${i}`);
    }
    expect(limiter.size).toBe(CLIENT_RATE_PRUNE_THRESHOLD);

    clock.advance(30_000);
    limiter.hit('recent');
    clock.advance(30_000); // `old-*` vừa hết cửa sổ, `recent` còn 30 s
    limiter.hit('new');

    expect(limiter.size).toBe(2);
    expect(limiter.hit('recent').allowed).toBe(true);
  });
});

describe('ClientRateLimitGuard', () => {
  const session: ClientSessionContext = {
    sessionId: 'c0de0000-0000-4000-8000-000000000001',
    customerId: '6f1c0000-0000-4000-8000-000000000002',
    deviceId: 'a3b90000-0000-4000-8000-000000000003',
    fingerprint: 'a'.repeat(64),
    appVersion: '1.2.0',
    ip: '203.0.113.9',
  };

  function setup() {
    const limiter = new ClientRateLimiter(new TestClock());
    const warn = jest.fn();
    const logger = { setContext: jest.fn(), warn } as unknown as PinoLogger;
    const setHeader = jest.fn();
    const req = {
      headers: { 'x-device-fingerprint': session.fingerprint, 'x-app-version': '1.2.0' },
      method: 'POST',
      path: '/api/client/license/heartbeat',
      ips: [session.ip],
      ip: '127.0.0.1',
      clientSession: session,
    } as unknown as ClientRequest;
    const ctx = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ setHeader }) }),
    } as unknown as ExecutionContext;
    return { guard: new ClientRateLimitGuard(limiter, logger), ctx, warn, setHeader };
  }

  it('lets 30 requests through and rejects the 31st with 429, Retry-After and a log line', () => {
    const { guard, ctx, warn, setHeader } = setup();
    for (let i = 0; i < 30; i++) {
      expect(guard.canActivate(ctx)).toBe(true);
    }
    expect(warn).not.toHaveBeenCalled();

    let error: unknown;
    try {
      guard.canActivate(ctx);
    } catch (err) {
      error = err;
    }

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getStatus()).toBe(429);
    expect((error as AppException).code).toBe(ErrorCode.RATE_LIMITED);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toEqual({
      event: 'client_request_rejected',
      code: ErrorCode.RATE_LIMITED,
      status: 429,
      method: 'POST',
      path: '/api/client/license/heartbeat',
      sessionId: session.sessionId,
      customerId: session.customerId,
      ip: session.ip,
      fingerprint: session.fingerprint,
      appVersion: '1.2.0',
    });
  });
});
