import type { Clock } from '../../common/time/clock';
import {
  FAILED_LOGIN_WINDOW_MS,
  LOGIN_ATTEMPTS_PRUNE_THRESHOLD,
  LOGIN_LOCK_MS,
  LoginAttemptsService,
} from './login-attempts.service';

const IP_A = '203.0.113.1';
const IP_B = '203.0.113.2';
const MINUTE = 60_000;

function setup() {
  let now = Date.parse('2026-12-05T01:00:00Z');
  const clock: Clock = { now: () => new Date(now) };
  const service = new LoginAttemptsService(clock);
  return {
    service,
    advance: (ms: number) => {
      now += ms;
    },
    fail: (times: number, username = 'an', ip = IP_A) => {
      for (let i = 0; i < times; i++) {
        service.registerFailure(username, ip);
      }
    },
  };
}

describe('LoginAttemptsService', () => {
  it('locks username + IP on the 5th failure within 15 minutes, not before', () => {
    const { service, fail } = setup();

    fail(4);
    expect(service.isLocked('an', IP_A)).toBe(false);
    fail(1);
    expect(service.isLocked('an', IP_A)).toBe(true);
  });

  it('keeps other IPs and other usernames unlocked', () => {
    const { service, fail } = setup();

    fail(5);

    expect(service.isLocked('an', IP_B)).toBe(false);
    expect(service.isLocked('binh', IP_A)).toBe(false);
  });

  it('treats the username case- and space-insensitively', () => {
    const { service, fail } = setup();

    fail(3, ' AN ');
    fail(2, 'an');

    expect(service.isLocked('An', IP_A)).toBe(true);
  });

  it('unlocks exactly 15 minutes after the 5th failure, then counts from zero', () => {
    const { service, fail, advance } = setup();
    fail(4);
    advance(5 * MINUTE);
    fail(1);

    advance(LOGIN_LOCK_MS - 1);
    expect(service.isLocked('an', IP_A)).toBe(true);
    advance(1);
    expect(service.isLocked('an', IP_A)).toBe(false);

    fail(4);
    expect(service.isLocked('an', IP_A)).toBe(false);
  });

  it('does not extend the lock when a failure is registered while locked', () => {
    const { service, fail, advance } = setup();
    fail(5);
    advance(10 * MINUTE);

    fail(3);
    advance(5 * MINUTE);

    expect(service.isLocked('an', IP_A)).toBe(false);
  });

  it('clear() resets the counter: 4 failures, success, 4 failures stays unlocked', () => {
    const { service, fail } = setup();

    fail(4);
    service.clear('an', IP_A);
    fail(4);

    expect(service.isLocked('an', IP_A)).toBe(false);
  });

  it('forgets failures older than 15 minutes: 4 failures, +15 min, 1 failure stays unlocked', () => {
    const { service, fail, advance } = setup();

    fail(4);
    advance(FAILED_LOGIN_WINDOW_MS);
    fail(1);

    expect(service.isLocked('an', IP_A)).toBe(false);
  });

  it('uses a sliding window: failures spread over less than 15 minutes still lock', () => {
    const { service, fail, advance } = setup();

    fail(1);
    advance(10 * MINUTE);
    fail(3);
    advance(5 * MINUTE - 1);
    fail(1);

    expect(service.isLocked('an', IP_A)).toBe(true);
  });

  it('prunes expired keys once the map grows past 10 000 keys', () => {
    const { service, fail, advance } = setup();
    for (let i = 0; i < LOGIN_ATTEMPTS_PRUNE_THRESHOLD - 1; i++) {
      fail(1, `user${i}`);
    }
    advance(MINUTE);
    fail(5, 'locked');
    fail(1, 'recent');
    expect(service.size).toBe(LOGIN_ATTEMPTS_PRUNE_THRESHOLD + 1);

    advance(FAILED_LOGIN_WINDOW_MS - MINUTE);
    fail(1, 'fresh');

    // Còn lại: khóa đang bị khóa tạm, khóa sai cách đây 14 phút và khóa vừa sai. Mọi khóa có lần
    // sai cuối đã quá 15 phút bị dọn.
    expect(service.size).toBe(3);
    expect(service.isLocked('locked', IP_A)).toBe(true);
    expect(service.isLocked('user0', IP_A)).toBe(false);
  });

  describe('begin / end (Story 7.2)', () => {
    it('reserves pending attempts so parallel logins never pass 5 failures', () => {
      const { service } = setup();

      const begun = Array.from({ length: 10 }, () => service.begin('an', IP_A));

      expect(begun.filter(Boolean)).toHaveLength(5);
      for (let i = 0; i < 5; i++) {
        service.end('an', IP_A, 'failure');
      }
      expect(service.isLocked('an', IP_A)).toBe(true);
      expect(service.begin('an', IP_A)).toBe(false);
    });

    it('behaves like isLocked when run one at a time', () => {
      const { service } = setup();

      for (let i = 0; i < 4; i++) {
        expect(service.begin('an', IP_A)).toBe(true);
        service.end('an', IP_A, 'failure');
      }
      expect(service.isLocked('an', IP_A)).toBe(false);
      expect(service.begin('an', IP_A)).toBe(true);
      service.end('an', IP_A, 'failure');
      expect(service.isLocked('an', IP_A)).toBe(true);
      expect(service.begin('an', IP_A)).toBe(false);
    });

    it('success clears the failures, neutral keeps them, and both release the slot', () => {
      const { service, fail } = setup();
      fail(3);

      expect(service.begin('an', IP_A)).toBe(true);
      service.end('an', IP_A, 'neutral');
      expect(service.size).toBe(1);
      fail(1);
      expect(service.begin('an', IP_A)).toBe(true);
      service.end('an', IP_A, 'success');
      expect(service.size).toBe(0);
      fail(4);
      expect(service.isLocked('an', IP_A)).toBe(false);
    });

    it('drops the key of a neutral attempt with nothing else to keep', () => {
      const { service } = setup();

      expect(service.begin('an', IP_A)).toBe(true);
      service.end('an', IP_A, 'neutral');

      expect(service.size).toBe(0);
    });

    it('keeps the slots of other pending attempts when one succeeds', () => {
      const { service } = setup();
      for (let i = 0; i < 5; i++) {
        expect(service.begin('an', IP_A)).toBe(true);
      }

      service.end('an', IP_A, 'success');

      // Bốn lượt còn đang kiểm vẫn giữ chỗ: lượt mới thứ năm được, thứ sáu thì không.
      expect(service.begin('an', IP_A)).toBe(true);
      expect(service.begin('an', IP_A)).toBe(false);
    });
  });
});
