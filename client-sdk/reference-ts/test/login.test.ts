import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LicenseClientError } from '../src/errors.ts';
import { MemoryStore, type SecureStore } from '../src/store.ts';
import { flipChar, iso, signPayload, tamperLicense } from './support/envelope-factory.ts';
import { flush } from './support/fake-clock.ts';
import { errorReply } from './support/fake-server.ts';
import {
  APP_SALT,
  APP_VERSION,
  DEVICE_NAME,
  FINGERPRINT,
  OS,
  RAW_ID,
  T0,
  createHarness,
  k1,
  k2,
  storeState,
} from './support/harness.ts';

/** `CLIENT_NONCE_PATTERN` của `packages/shared` (base64url 16 byte, 22 ký tự). */
const CLIENT_NONCE_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/;

async function loginError(promise: Promise<unknown>): Promise<LicenseClientError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LicenseClientError) {
      return error;
    }
    throw error;
  }
  throw new Error('login phải ném LicenseClientError');
}

describe('login: thành công (TCCN 1)', () => {
  it('gửi đủ 7 trường body, xác minh envelope, lưu token, envelope, lastServerTime', async () => {
    const h = createHarness();
    h.server.reply(
      h.server.login(k1, {
        sessionToken: 'tok-abc',
        fields: { warn: true, daysLeft: 2, expiresAt: '2026-12-15T16:59:59.000Z' },
      }),
    );

    const result = await h.client.login('khach01', 'mat-khau-123');

    expect(h.server.requests).toHaveLength(1);
    const [request] = h.server.requests;
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe('/auth/login');
    const body = request?.body as Record<string, unknown>;
    expect(Object.keys(body)).toEqual([
      'username',
      'password',
      'fingerprint',
      'deviceName',
      'os',
      'appVersion',
      'nonce',
    ]);
    expect(body).toMatchObject({
      username: 'khach01',
      password: 'mat-khau-123',
      fingerprint: createHash('sha256')
        .update(APP_SALT + RAW_ID, 'utf8')
        .digest('hex'),
      deviceName: DEVICE_NAME,
      os: OS,
      appVersion: '1.0.0',
    });
    expect(body.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(body.nonce).toMatch(CLIENT_NONCE_PATTERN);
    expect(request?.headers['x-app-version']).toBe(APP_VERSION);
    expect(request?.headers['x-device-fingerprint']).toBe(FINGERPRINT);
    expect(request?.headers.authorization).toBeUndefined();

    expect(result).toMatchObject({
      mustChangePassword: false,
      state: {
        type: 'open',
        status: 'ACTIVE',
        offline: false,
        remainingMs: null,
        warn: true,
        daysLeft: 2,
        expiresAt: '2026-12-15T16:59:59.000Z',
      },
    });
    expect(h.states).toEqual([result.state]);
    expect(await storeState(h.store)).toEqual({
      sessionToken: 'tok-abc',
      envelope: h.server.sentEnvelope(0),
      lastServerTime: iso(T0),
    });
  });

  it('mỗi request có nonce mới', async () => {
    const h = createHarness();
    h.server.reply(h.server.login(k1), h.server.login(k1));
    await h.client.login('khach01', 'mat-khau-123');
    await h.client.login('khach01', 'mat-khau-123');
    const [first, second] = h.server.requests.map((r) => (r.body as { nonce: string }).nonce);
    expect(first).not.toBe(second);
  });

  it('cờ mustChangePassword: phát mustChangePassword, vẫn trả trạng thái theo envelope', async () => {
    const h = createHarness();
    h.server.reply(h.server.login(k1, { mustChangePassword: true, fields: { status: 'TRIAL' } }));
    const result = await h.client.login('khach01', 'mat-tam-123');
    expect(result).toMatchObject({
      mustChangePassword: true,
      state: { type: 'open', status: 'TRIAL' },
    });
    expect(h.states).toEqual([{ type: 'mustChangePassword' }]);
    expect((await storeState(h.store)).sessionToken).toBe('session-token-1');
  });

  it('login trả envelope EXPIRED vẫn đăng nhập được, trạng thái expired', async () => {
    const h = createHarness();
    h.server.reply(
      h.server.login(k1, { fields: { status: 'EXPIRED', expiresAt: iso(T0 - 1000) } }),
    );
    const result = await h.client.login('khach01', 'mat-khau-123');
    expect(result.state).toEqual({ type: 'expired', status: 'EXPIRED', expiresAt: iso(T0 - 1000) });
    expect((await storeState(h.store)).sessionToken).toBe('session-token-1');
  });

  it('envelope 200 ký bằng k2 được nhận', async () => {
    const h = createHarness();
    h.server.reply(h.server.login(k2));
    const result = await h.client.login('khach01', 'mat-khau-123');
    expect(result.state.type).toBe('open');
  });

  it.each([
    ['nonce khác', { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' }],
    ['dấu vân tay khác', { fingerprint: 'f'.repeat(64) }],
    ['status DEVICE_LIMIT ở 200', { status: 'DEVICE_LIMIT' as const }],
  ])('200 với envelope sai (%s): INVALID_RESPONSE, không lưu gì', async (_name, fields) => {
    const h = createHarness();
    h.server.reply(h.server.login(k1, { fields }));
    const error = await loginError(h.client.login('khach01', 'mat-khau-123'));
    expect(error.code).toBe('INVALID_RESPONSE');
    expect((h.store as MemoryStore).snapshot()).toEqual({});
    expect(h.states).toEqual([]);
  });

  it('200 thiếu sessionToken hoặc envelope bị sửa: INVALID_RESPONSE', async () => {
    const h = createHarness();
    h.server.reply(
      (request) => {
        const reply = h.server.login(k1)(request) as { kind: 'http'; status: number; body: object };
        return { ...reply, body: { ...reply.body, sessionToken: '' } };
      },
      (request) => {
        const reply = h.server.login(k1)(request) as {
          kind: 'http';
          status: number;
          body: { envelope: { kid: string; license: string; sig: string } };
        };
        return { ...reply, body: { ...reply.body, envelope: tamperLicense(reply.body.envelope) } };
      },
    );
    expect((await loginError(h.client.login('a', 'b'))).code).toBe('INVALID_RESPONSE');
    expect((await loginError(h.client.login('a', 'b'))).code).toBe('INVALID_RESPONSE');
    expect((h.store as MemoryStore).snapshot()).toEqual({});
  });
});

describe('login: lỗi (TCCN 2)', () => {
  it('401, 429, 409, 403 DEVICE_LIMIT, 403 LOCKED, 403 LOCKED sửa byte: đúng code, store luôn rỗng', async () => {
    const h = createHarness();
    const devices = [
      { name: 'MacBook Air', lastSeenAt: '2026-12-12T08:00:00.000Z' },
      { name: 'iMac văn phòng', lastSeenAt: '2026-12-10T02:30:00.000Z' },
    ];
    h.server.reply(
      errorReply(401, 'INVALID_CREDENTIALS', {}, 'Sai tên đăng nhập hoặc mật khẩu.'),
      errorReply(429, 'RATE_LIMITED', {}, 'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.'),
      errorReply(409, 'SESSION_ACTIVE_ELSEWHERE'),
      h.server.loginRejection(k1, 'DEVICE_LIMIT', { details: { devices } }),
      h.server.loginRejection(k1, 'LOCKED', { reason: 'Chưa thanh toán' }),
      h.server.loginRejection(k1, 'LOCKED', {
        reason: 'Chưa thanh toán',
        transform: tamperLicense,
      }),
    );

    const errors: LicenseClientError[] = [];
    for (let i = 0; i < 6; i += 1) {
      errors.push(await loginError(h.client.login('khach01', 'sai-mat-khau')));
      expect((h.store as MemoryStore).snapshot()).toEqual({});
    }

    expect(errors.map((e) => [e.code, e.status])).toEqual([
      ['INVALID_CREDENTIALS', 401],
      ['RATE_LIMITED', 429],
      ['SESSION_ACTIVE_ELSEWHERE', 409],
      ['DEVICE_LIMIT', 403],
      ['LOCKED', 403],
      ['INVALID_RESPONSE', 403],
    ]);
    expect(errors[0]?.message).toBe('Sai tên đăng nhập hoặc mật khẩu.');
    expect(errors[1]?.message).toBe('Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.');
    expect(errors[3]?.devices).toEqual(devices);
    expect(errors[3]?.reason).toBeUndefined();
    expect(errors[4]?.reason).toBe('Chưa thanh toán');
    expect(errors[4]?.devices).toBeUndefined();
    expect(errors[5]?.reason).toBeUndefined();
    expect(errors[5]?.devices).toBeUndefined();
    expect(errors[5]?.details).toEqual({});
    for (const error of [errors[0], errors[1], errors[2]]) {
      expect(error?.reason).toBeUndefined();
      expect(error?.devices).toBeUndefined();
    }
    expect(h.states).toEqual([]);
  });

  it('403 DELETED, TRIAL_USED_ON_DEVICE có envelope đúng: mã lỗi, không reason, không devices', async () => {
    const h = createHarness();
    h.server.reply(
      h.server.loginRejection(k1, 'DELETED'),
      h.server.loginRejection(k2, 'TRIAL_USED_ON_DEVICE'),
    );
    const deleted = await loginError(h.client.login('a', 'b'));
    const trial = await loginError(h.client.login('a', 'b'));
    expect([deleted.code, trial.code]).toEqual(['DELETED', 'TRIAL_USED_ON_DEVICE']);
    expect([deleted.reason, deleted.devices, trial.reason, trial.devices]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('403 từ chối có envelope không khớp: INVALID_RESPONSE, không reason, không devices', async () => {
    const h = createHarness();
    const devices = [{ name: 'Máy A', lastSeenAt: '2026-12-12T08:00:00.000Z' }];
    h.server.reply(
      // Thiếu envelope.
      errorReply(403, 'DEVICE_LIMIT', { devices }),
      // kid không có trong PUBLIC_KEYS.
      h.server.loginRejection(k1, 'DEVICE_LIMIT', {
        details: { devices },
        transform: (e) => ({ ...e, kid: 'k9' }),
      }),
      // nonce khác nonce của request.
      h.server.loginRejection(k1, 'LOCKED', {
        reason: 'Nợ',
        fields: { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' },
      }),
      // dấu vân tay của máy khác.
      h.server.loginRejection(k1, 'LOCKED', {
        reason: 'Nợ',
        fields: { fingerprint: 'e'.repeat(64) },
      }),
      // chữ ký sai.
      h.server.loginRejection(k1, 'LOCKED', {
        reason: 'Nợ',
        transform: (e) => ({ ...e, sig: flipChar(e.sig) }),
      }),
      // envelope LOCKED hợp lệ nhưng mã lỗi là DEVICE_LIMIT.
      (request) =>
        errorReply(403, 'DEVICE_LIMIT', {
          devices,
          envelope: signPayload(
            k1,
            h.server.payloadFor(request, { status: 'LOCKED', reason: 'Nợ' }),
          ),
        }),
    );

    for (let i = 0; i < 6; i += 1) {
      const error = await loginError(h.client.login('a', 'b'));
      expect([error.code, error.reason, error.devices]).toEqual([
        'INVALID_RESPONSE',
        undefined,
        undefined,
      ]);
    }
    expect((h.store as MemoryStore).snapshot()).toEqual({});
  });

  it('mã từ chối với HTTP khác 403 vẫn phải có envelope xác minh được', async () => {
    const h = createHarness();
    h.server.reply(
      errorReply(409, 'LOCKED'),
      errorReply(401, 'DEVICE_LIMIT', { devices: [{ name: 'Máy A', lastSeenAt: iso(T0) }] }),
    );
    for (let i = 0; i < 2; i += 1) {
      const error = await loginError(h.client.login('a', 'b'));
      expect([error.code, error.reason, error.devices]).toEqual([
        'INVALID_RESPONSE',
        undefined,
        undefined,
      ]);
    }
    expect((h.store as MemoryStore).snapshot()).toEqual({});
  });

  it('lỗi mạng: NETWORK; 5xx không đọc được body: NETWORK; 500 có body: mã của server; 3xx: INVALID_RESPONSE', async () => {
    const h = createHarness();
    h.server.reply(
      { kind: 'networkError' },
      { kind: 'http', status: 502 },
      errorReply(500, 'INTERNAL_ERROR', {}, 'Lỗi hệ thống.'),
      { kind: 'http', status: 302 },
      { kind: 'http', status: 400, text: '<html>Bad request</html>' },
    );
    const codes: [string, number | null][] = [];
    for (let i = 0; i < 5; i += 1) {
      const error = await loginError(h.client.login('a', 'b'));
      codes.push([error.code, error.status]);
    }
    expect(codes).toEqual([
      ['NETWORK', null],
      ['NETWORK', 502],
      ['INTERNAL_ERROR', 500],
      ['INVALID_RESPONSE', 302],
      ['INVALID_RESPONSE', 400],
    ]);
    expect((h.store as MemoryStore).snapshot()).toEqual({});
  });

  it('400 VALIDATION_ERROR giữ details.fields', async () => {
    const h = createHarness();
    const fields = [{ field: 'password', message: 'Nhập mật khẩu.' }];
    h.server.reply(errorReply(400, 'VALIDATION_ERROR', { fields }));
    const error = await loginError(h.client.login('a', ''));
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR', status: 400, details: { fields } });
  });
});

describe('login bị thay thế giữa chừng', () => {
  it('logout() trong lúc login đang lưu: login không báo thành công, store rỗng, chỉ phát loginRequired', async () => {
    const inner = new MemoryStore();
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store: SecureStore = {
      get: (key) => inner.get(key),
      set: async (key, value) => {
        await hold;
        await inner.set(key, value);
      },
      delete: (key) => inner.delete(key),
    };
    const h = createHarness({ store });
    h.server.reply(h.server.login(k1));
    const login = h.client.login('khach01', 'MatKhau#1');
    await flush();
    const logout = h.client.logout();
    release();

    const result = await login;
    await logout;
    expect(result.state.type).toBe('loginRequired');
    expect(result.mustChangePassword).toBe(false);
    expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
    expect(await storeState(h.store)).toEqual({
      sessionToken: null,
      envelope: null,
      lastServerTime: null,
    });
  });
});
