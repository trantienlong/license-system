import { describe, expect, it } from 'vitest';
import type { LicenseAnnouncement, LicenseUpdateInfo } from '../src/types.ts';
import { HOUR_MS, iso } from './support/envelope-factory.ts';
import { flush } from './support/fake-clock.ts';
import { errorReply } from './support/fake-server.ts';
import {
  T0,
  TOKEN,
  createHarness,
  k1,
  loggedInStore,
  storeState,
  storedEnvelope,
} from './support/harness.ts';

const ANNOUNCEMENTS: LicenseAnnouncement[] = [
  { id: 'a1', title: 'Bảo trì', content: 'Tối nay bảo trì.\nVui lòng lưu bài.', level: 'WARNING' },
];
const UPDATE_AVAILABLE: LicenseUpdateInfo = {
  required: false,
  available: true,
  latest: '1.1.0',
  min: '1.0.0',
  url: 'https://example.com/avf-1.1.0.dmg',
  notes: 'Sửa lỗi',
};
const UPDATE_REQUIRED: LicenseUpdateInfo = {
  required: true,
  available: true,
  latest: '1.3.0',
  min: '1.2.0',
  url: 'https://example.com/avf-1.3.0.dmg',
  notes: null,
};

describe('gate theo trạng thái (TCCN 3)', () => {
  it('7 trạng thái phát open, open, updateRequired, expired, expired, locked, locked; store giữ envelope mới nhất', async () => {
    // lastServerTime cũ lớn hơn serverTime của lần check đầu: phải giữ max.
    const later = iso(T0 + 30 * 60_000);
    const h = createHarness({ initial: { ...loggedInStore(), lastServerTime: later } });
    h.server.reply(
      h.server.license(k1, {
        warn: true,
        daysLeft: 2,
        expiresAt: '2026-12-15T16:59:59.000Z',
        announcements: ANNOUNCEMENTS,
        update: UPDATE_AVAILABLE,
      }),
      h.server.license(k1, { status: 'TRIAL' }),
      h.server.license(k1, { status: 'UPDATE_REQUIRED', update: UPDATE_REQUIRED }),
      h.server.license(k1, { status: 'EXPIRED', expiresAt: iso(T0 - 1000), daysLeft: 0 }),
      h.server.license(k1, { status: 'PENDING_PAYMENT', expiresAt: null, daysLeft: null }),
      h.server.license(k1, { status: 'LOCKED', reason: 'Chưa thanh toán' }),
      h.server.license(k1, { status: 'DELETED' }),
    );

    const expectedLast: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const state = await h.client.gate();
      expect(h.states.at(-1)).toBe(state);
      const stored = await storeState(h.store);
      expect(stored.sessionToken).toBe(TOKEN);
      expect(stored.envelope).toEqual(h.server.sentEnvelope(i));
      expectedLast.push(stored.lastServerTime ?? '');
      await h.clock.advance(20 * 60_000);
    }

    expect(h.states).toEqual([
      {
        type: 'open',
        status: 'ACTIVE',
        offline: false,
        remainingMs: null,
        warn: true,
        daysLeft: 2,
        expiresAt: '2026-12-15T16:59:59.000Z',
        heartbeatSec: 300,
        update: UPDATE_AVAILABLE,
        announcements: ANNOUNCEMENTS,
      },
      expect.objectContaining({ type: 'open', status: 'TRIAL', offline: false }),
      { type: 'updateRequired', update: UPDATE_REQUIRED },
      { type: 'expired', status: 'EXPIRED', expiresAt: iso(T0 - 1000) },
      { type: 'expired', status: 'PENDING_PAYMENT', expiresAt: null },
      { type: 'locked', status: 'LOCKED', reason: 'Chưa thanh toán' },
      { type: 'locked', status: 'DELETED', reason: null },
    ]);
    // Lần 1 (T0) nhỏ hơn mốc cũ T0+30', lần 2 (T0+20') vẫn nhỏ hơn; từ lần 3 serverTime lớn hơn.
    expect(expectedLast).toEqual([
      later,
      later,
      iso(T0 + 40 * 60_000),
      iso(T0 + 60 * 60_000),
      iso(T0 + 80 * 60_000),
      iso(T0 + 100 * 60_000),
      iso(T0 + 120 * 60_000),
    ]);
    // Không bật heartbeat, không offline: không còn hẹn giờ nào (timer chờ request đã hủy).
    expect(h.clock.pending()).toEqual([]);
    expect(h.server.requests.map((r) => r.path)).toEqual(Array(7).fill('/license/check'));
  });

  it('request check có Authorization, X-App-Version, X-Device-Fingerprint và body { nonce }', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply(h.server.license(k1));
    await h.client.gate();
    const [request] = h.server.requests;
    expect(request?.method).toBe('POST');
    expect(request?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(request?.headers['x-app-version']).toBe('1.0.0');
    expect(request?.headers['x-device-fingerprint']).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(request?.body as object)).toEqual(['nonce']);
  });

  it('store không có token: phát loginRequired, không gọi server', async () => {
    const h = createHarness();
    expect(await h.client.gate()).toEqual({ type: 'loginRequired', code: null });
    expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
    expect(h.server.requests).toHaveLength(0);
  });
});

describe('gate: phản hồi không tin được (I/O matrix)', () => {
  it.each([
    ['200 body không phải JSON', { kind: 'http' as const, status: 200, text: 'not json' }],
    ['200 không có envelope', { kind: 'http' as const, status: 200, body: {} }],
    ['302 chuyển hướng', { kind: 'http' as const, status: 302 }],
    ['403 mã khác MUST_CHANGE_PASSWORD', errorReply(403, 'FORBIDDEN')],
    ['403 không đọc được body', { kind: 'http' as const, status: 403, text: '<html>' }],
    ['418 lạ', errorReply(418, 'TEAPOT')],
  ])('%s: noConnection INVALID_RESPONSE, không offline, không ghi store', async (_name, reply) => {
    const initial = loggedInStore();
    const h = createHarness({ initial, wall: T0 + HOUR_MS });
    h.server.reply(reply);
    expect(await h.client.gate()).toEqual({ type: 'noConnection', reason: 'INVALID_RESPONSE' });
    expect(await storeState(h.store)).toEqual({
      sessionToken: TOKEN,
      envelope: JSON.parse(initial.envelope ?? 'null'),
      lastServerTime: initial.lastServerTime,
    });
    expect(h.clock.pending()).toEqual([]);
  });

  it('200 envelope có status DEVICE_LIMIT (không thuộc tập của check): INVALID_RESPONSE', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply(h.server.license(k1, { status: 'DEVICE_LIMIT' }));
    expect(await h.client.gate()).toEqual({ type: 'noConnection', reason: 'INVALID_RESPONSE' });
  });
});

describe('gate: hết thời gian chờ thật (AbortController + đồng hồ giả)', () => {
  it('server không trả lời: hủy request sau 15 giây và vào offline grace', async () => {
    const h = createHarness({ initial: loggedInStore(), wall: T0 + HOUR_MS });
    h.server.reply({ kind: 'hang' });
    const pending = h.client.gate();
    await flush();
    expect(h.server.requests).toHaveLength(1);
    expect(h.clock.pending()).toEqual([{ delay: 15_000, remaining: 15_000 }]);
    await h.clock.advance(14_999);
    expect(h.states).toEqual([]);
    await h.clock.advance(1);
    const state = await pending;
    expect(state).toMatchObject({ type: 'open', offline: true });
    // Hết giờ chờ lúc T0+1h+15s; offlineValidUntil = T0+24h.
    expect(state).toMatchObject({ remainingMs: 23 * HOUR_MS - 15_000 });
    expect(h.clock.pending()).toEqual([{ delay: 60_000, remaining: 60_000 }]);
  });

  it('requestTimeoutMs tùy chỉnh', async () => {
    const h = createHarness({ initial: loggedInStore(), requestTimeoutMs: 2_000 });
    h.server.reply({ kind: 'hang' });
    const pending = h.client.gate();
    await flush();
    expect(h.clock.pending()).toEqual([{ delay: 2_000, remaining: 2_000 }]);
    await h.clock.advance(2_000);
    expect(await pending).toMatchObject({ type: 'open', offline: true });
  });

  it('envelope đã lưu bị hỏng JSON: mất mạng thì noConnection NETWORK', async () => {
    const h = createHarness({ initial: { ...loggedInStore(), envelope: '{not json' } });
    h.server.reply({ kind: 'networkError' });
    expect(await h.client.gate()).toEqual({ type: 'noConnection', reason: 'NETWORK' });
    expect(h.clock.pending()).toEqual([]);
  });

  it('envelope đã lưu của máy khác không mở app offline', async () => {
    const h = createHarness({
      initial: loggedInStore(storedEnvelope({ fingerprint: 'a'.repeat(64) })),
    });
    h.server.reply({ kind: 'networkError' });
    expect(await h.client.gate()).toEqual({ type: 'noConnection', reason: 'NETWORK' });
  });
});
