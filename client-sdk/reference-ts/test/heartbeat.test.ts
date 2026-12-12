import { describe, expect, it } from 'vitest';
import { iso } from './support/envelope-factory.ts';
import { flush } from './support/fake-clock.ts';
import type { Reply } from './support/fake-server.ts';
import { MemoryStore, type SecureStore } from '../src/store.ts';
import {
  APP_VERSION,
  FINGERPRINT,
  T0,
  TOKEN,
  createHarness,
  k1,
  loggedInStore,
  storeState,
} from './support/harness.ts';

const CLIENT_NONCE_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/;

/** Harness đã gate `open` online (heartbeatSec 300 trừ khi đổi `fields`). */
async function openHarness(
  fields: Parameters<ReturnType<typeof createHarness>['server']['license']>[1] = {},
) {
  const h = createHarness({ initial: loggedInStore() });
  h.server.reply(h.server.license(k1, fields));
  expect(await h.client.gate()).toMatchObject({ type: 'open', offline: false, heartbeatSec: 300 });
  return h;
}

describe('heartbeat (TCCN 11)', () => {
  it('mỗi chu kỳ đúng một POST /license/heartbeat nonce mới; heartbeatSec 120 rút chu kỳ; LOCKED phát locked và dừng', async () => {
    const h = await openHarness();
    h.server.reply(
      h.server.license(k1),
      h.server.license(k1, { heartbeatSec: 120 }),
      h.server.license(k1, { status: 'LOCKED', reason: 'Vi phạm điều khoản' }),
    );

    await h.client.startHeartbeat();
    expect(h.clock.pending()).toEqual([{ delay: 300_000, remaining: 300_000 }]);

    await h.clock.advance(299_999);
    expect(h.server.requests).toHaveLength(1);
    await h.clock.advance(1);
    expect(h.server.requests).toHaveLength(2);
    expect(h.states.at(-1)).toMatchObject({ type: 'open', offline: false });
    expect(h.clock.pending()).toEqual([{ delay: 300_000, remaining: 300_000 }]);

    await h.clock.advance(300_000);
    expect(h.server.requests).toHaveLength(3);
    expect(h.states.at(-1)).toMatchObject({ type: 'open', heartbeatSec: 120 });
    expect(h.clock.pending()).toEqual([{ delay: 120_000, remaining: 120_000 }]);

    await h.clock.advance(119_999);
    expect(h.server.requests).toHaveLength(3);
    await h.clock.advance(1);
    expect(h.server.requests).toHaveLength(4);
    expect(h.states.at(-1)).toEqual({
      type: 'locked',
      status: 'LOCKED',
      reason: 'Vi phạm điều khoản',
    });
    expect(h.clock.pending()).toEqual([]);

    await h.clock.advance(3_600_000);
    expect(h.server.requests).toHaveLength(4);
    expect(h.server.unexpected).toBe(0);

    const heartbeats = h.server.requests.slice(1);
    expect(heartbeats.map((r) => [r.method, r.path])).toEqual(
      Array(3).fill(['POST', '/license/heartbeat']),
    );
    for (const request of heartbeats) {
      expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.headers['x-app-version']).toBe(APP_VERSION);
      expect(request.headers['x-device-fingerprint']).toBe(FINGERPRINT);
    }
    const nonces = h.server.requests.map((r) => (r.body as { nonce: string }).nonce);
    expect(new Set(nonces).size).toBe(4);
    for (const nonce of nonces) {
      expect(nonce).toMatch(CLIENT_NONCE_PATTERN);
    }
    // Envelope LOCKED được lưu để offline không vượt qua được.
    expect((await storeState(h.store)).envelope).toEqual(h.server.sentEnvelope(3));
  });

  it('lỗi mạng khi grace còn hợp lệ: giữ open offline, thử lại heartbeat sau 60 giây, có mạng lại thì về chu kỳ 300 giây', async () => {
    const h = await openHarness();
    h.server.reply({ kind: 'networkError' }, { kind: 'http', status: 503 }, h.server.license(k1));
    await h.client.startHeartbeat();

    await h.clock.advance(300_000);
    expect(h.states.at(-1)).toMatchObject({ type: 'open', offline: true });
    expect(h.clock.pending()).toEqual([{ delay: 60_000, remaining: 60_000 }]);

    await h.clock.advance(60_000);
    expect(h.states.at(-1)).toMatchObject({ type: 'open', offline: true });

    await h.clock.advance(60_000);
    expect(h.states.at(-1)).toMatchObject({ type: 'open', offline: false });
    expect(h.clock.pending()).toEqual([{ delay: 300_000, remaining: 300_000 }]);
    expect(h.server.requests.slice(1).map((r) => r.path)).toEqual(
      Array(3).fill('/license/heartbeat'),
    );
  });

  it('lỗi mạng khi grace đã hết: phát noConnection và dừng heartbeat', async () => {
    // offlineValidUntil = T0 + 4 phút < lần heartbeat (T0 + 5 phút).
    const h = await openHarness({ offlineValidUntil: iso(T0 + 4 * 60_000) });
    h.server.reply({ kind: 'networkError' });
    await h.client.startHeartbeat();
    await h.clock.advance(300_000);
    expect(h.states.at(-1)).toEqual({ type: 'noConnection', reason: 'OFFLINE_EXPIRED' });
    expect(h.clock.pending()).toEqual([]);
    await h.clock.advance(3_600_000);
    expect(h.server.requests).toHaveLength(2);
  });

  it('heartbeat nhận phản hồi không tin được: noConnection INVALID_RESPONSE và dừng', async () => {
    const h = await openHarness();
    h.server.reply(h.server.license(k1, { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' }));
    await h.client.startHeartbeat();
    await h.clock.advance(300_000);
    expect(h.states.at(-1)).toEqual({ type: 'noConnection', reason: 'INVALID_RESPONSE' });
    expect(h.clock.pending()).toEqual([]);
  });

  it('stopHeartbeat(): không còn request nào khi tua tiếp, kể cả khi đang thử lại offline', async () => {
    const h = await openHarness();
    h.server.reply({ kind: 'networkError' });
    await h.client.startHeartbeat();
    await h.clock.advance(300_000);
    expect(h.clock.pending()).toEqual([{ delay: 60_000, remaining: 60_000 }]);

    h.client.stopHeartbeat();
    expect(h.clock.pending()).toEqual([]);
    await h.clock.advance(10 * 3_600_000);
    expect(h.server.requests).toHaveLength(2);
  });

  it('lần chạy nền lỗi (store.get ném): phát noConnection NETWORK, không hẹn tiếp, không mở mãi', async () => {
    const inner = new MemoryStore(loggedInStore());
    let failing = false;
    const store: SecureStore = {
      get: (key) => (failing ? Promise.reject(new Error('EACCES')) : inner.get(key)),
      set: (key, value) => inner.set(key, value),
      delete: (key) => inner.delete(key),
    };
    const h = createHarness({ store });
    h.server.reply({ kind: 'networkError' });
    expect(await h.client.gate()).toMatchObject({ type: 'open', offline: true });
    expect(h.clock.pending()).toEqual([{ delay: 60_000, remaining: 60_000 }]);

    failing = true;
    await h.clock.advance(60_000);
    expect(h.states.at(-1)).toEqual({ type: 'noConnection', reason: 'NETWORK' });
    expect(h.clock.pending()).toEqual([]);
    expect(h.server.requests).toHaveLength(1);
  });

  it('startHeartbeat khi chưa gate trong lần chạy này: theo heartbeatSec của envelope đã lưu', async () => {
    const h = createHarness({ initial: loggedInStore() });
    await h.client.startHeartbeat();
    expect(h.clock.pending()).toEqual([{ delay: 300_000, remaining: 300_000 }]);
    h.client.stopHeartbeat();
  });

  it('startHeartbeat không có envelope: mặc định 300 giây', async () => {
    const h = createHarness({ initial: { sessionToken: 'tok' } });
    await h.client.startHeartbeat();
    expect(h.clock.pending()).toEqual([{ delay: 300_000, remaining: 300_000 }]);
    h.client.stopHeartbeat();
  });
});

describe('kết quả cũ sau logout (I/O matrix)', () => {
  it('heartbeat đang bay khi logout(): bỏ kết quả, không ghi store, không phát', async () => {
    const h = await openHarness();
    let release: () => void = () => undefined;
    const gateOpen = new Promise<void>((resolve) => {
      release = resolve;
    });
    const heartbeat = h.server.license(k1, { status: 'LOCKED', reason: 'muộn' });
    h.server.reply(
      async (request): Promise<Reply> => {
        await gateOpen;
        return heartbeat(request);
      },
      { kind: 'http', status: 204 },
    );
    await h.client.startHeartbeat();
    await h.clock.advance(300_000);
    expect(h.server.requests.at(-1)?.path).toBe('/license/heartbeat');

    await h.client.logout();
    expect(h.states.at(-1)).toEqual({ type: 'loginRequired', code: null });
    const statesAfterLogout = h.states.length;

    release();
    await flush();
    expect(h.states).toHaveLength(statesAfterLogout);
    expect(await storeState(h.store)).toEqual({
      sessionToken: null,
      envelope: null,
      lastServerTime: null,
    });
    expect(h.clock.pending()).toEqual([]);
  });

  it('heartbeat cũ trả về sau gate() mới hơn: bỏ kết quả cũ, giữ locked và envelope LOCKED', async () => {
    const h = await openHarness();
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const active = h.server.license(k1);
    h.server.reply(
      async (request): Promise<Reply> => {
        await hold;
        return active(request);
      },
      h.server.license(k1, { status: 'LOCKED', reason: 'Nợ phí' }),
    );
    await h.client.startHeartbeat();
    await h.clock.advance(300_000);
    expect(h.server.requests.at(-1)?.path).toBe('/license/heartbeat');

    const locked = { type: 'locked', status: 'LOCKED', reason: 'Nợ phí' };
    expect(await h.client.gate()).toEqual(locked);
    const lockedEnvelope = h.server.sentEnvelope();
    const statesAfterGate = h.states.length;

    release();
    await flush();
    expect(h.server.replies).toHaveLength(3);
    expect(h.states).toHaveLength(statesAfterGate);
    expect(h.states.at(-1)).toEqual(locked);
    expect((await storeState(h.store)).envelope).toEqual(lockedEnvelope);
    expect(h.clock.pending()).toEqual([]);
  });

  it('gate đang bay khi logout(): gate trả trạng thái hiện hành, không ghi store', async () => {
    const h = createHarness({ initial: loggedInStore() });
    let release: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reply = h.server.license(k1);
    h.server.reply(
      async (request): Promise<Reply> => {
        await wait;
        return reply(request);
      },
      { kind: 'http', status: 204 },
    );
    const pending = h.client.gate();
    await flush();
    await h.client.logout();
    release();
    expect(await pending).toEqual({ type: 'loginRequired', code: null });
    expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
    expect((await storeState(h.store)).sessionToken).toBeNull();
  });
});
