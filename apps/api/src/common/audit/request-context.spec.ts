import type { Response } from 'express';
import { AdminRole } from '@license-system/shared';
import type { AdminRequest } from '../auth/admin-request';
import { RequestContextMiddleware, currentRequest } from './request-context';

const middleware = new RequestContextMiddleware();
const res = {} as Response;
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeRequest(name: string): AdminRequest {
  return { headers: { 'x-name': name } } as unknown as AdminRequest;
}

/** Chạy `work` như phần còn lại của request (sau `next()`), trả kết quả khi xong. */
function withRequest<T>(req: AdminRequest, work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    middleware.use(req, res, () => {
      work().then(resolve, reject);
    });
  });
}

describe('RequestContextMiddleware / currentRequest', () => {
  it('has no request outside the middleware', () => {
    expect(currentRequest()).toBeUndefined();
  });

  it('exposes the request to everything that runs after next(), across awaits and timers', async () => {
    const req = fakeRequest('a');

    const seen = await withRequest(req, async () => {
      const first = currentRequest();
      await tick(5);
      const afterTimer = currentRequest();
      await Promise.resolve();
      return [first, afterTimer, await new Promise((r) => setImmediate(() => r(currentRequest())))];
    });

    expect(seen).toEqual([req, req, req]);
    expect(currentRequest()).toBeUndefined();
  });

  it('sees req.user attached later (by the guard), because it keeps the request object', async () => {
    const req = fakeRequest('a');

    const user = await withRequest(req, async () => {
      await tick();
      req.user = {
        id: 'u1',
        username: 'an',
        fullName: 'An',
        role: AdminRole.STAFF,
        mustChangePassword: false,
      };
      await tick();
      return currentRequest()?.user?.id;
    });

    expect(user).toBe('u1');
  });

  it('keeps concurrent requests apart', async () => {
    const a = fakeRequest('a');
    const b = fakeRequest('b');

    const [seenA, seenB] = await Promise.all([
      withRequest(a, async () => {
        await tick(20);
        return currentRequest();
      }),
      withRequest(b, async () => {
        await tick(1);
        return currentRequest();
      }),
    ]);

    expect(seenA).toBe(a);
    expect(seenB).toBe(b);
  });
});
