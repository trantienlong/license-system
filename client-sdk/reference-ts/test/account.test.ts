import { describe, expect, it } from 'vitest';
import { LicenseClientError } from '../src/errors.ts';
import type { ClientAccount, ClientMeta, ClientRenewalInfo } from '../src/types.ts';
import { errorReply } from './support/fake-server.ts';
import {
  APP_VERSION,
  FINGERPRINT,
  TOKEN,
  createHarness,
  loggedInStore,
  storeState,
} from './support/harness.ts';

const ACCOUNT: ClientAccount = {
  fullName: 'Nguyễn Văn A',
  code: 'KH000123',
  username: 'khach01',
  planName: 'Gói 1 tháng',
  firstActivatedAt: '2026-11-01T03:00:00.000Z',
  expiresAt: '2027-01-12T16:59:59.000Z',
  daysLeft: 30,
  status: 'ACTIVE',
  devices: { used: 1, max: 2, currentName: 'MacBook test' },
  renewals: [
    {
      paidAt: '2026-12-12T03:00:00.000Z',
      planName: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: 'MONTH',
      amount: 450_000,
      newExpiresAt: '2027-01-12T16:59:59.000Z',
    },
  ],
  support: { name: 'Trần B', phone: '0900000000', zalo: null },
};

const RENEWAL: ClientRenewalInfo = {
  plans: [
    {
      id: 'p1',
      name: 'Gói 1 tháng',
      description: null,
      durationValue: 1,
      durationUnit: 'MONTH',
      price: 450_000,
      maxDevices: 1,
    },
  ],
  bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY A' },
  transferContent: 'GH KH000123',
  defaultPlanId: 'p1',
  qrPngBase64: 'iVBORw0KGgo=',
  qrPayload: '000201010212...6304ABCD',
  support: { name: 'Trần B', phone: '0900000000', zalo: '0900000000' },
};

const META: ClientMeta = {
  supportPhone: '0900000000',
  supportZalo: '0900000000',
  companyName: 'Công ty A',
  logoUrl: '/api/client/logo',
};

const EMPTY_STORE = { sessionToken: null, envelope: null, lastServerTime: null };

async function rejected(promise: Promise<unknown>): Promise<LicenseClientError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LicenseClientError) {
      return error;
    }
    throw error;
  }
  throw new Error('phải ném LicenseClientError');
}

describe('tài khoản, gia hạn, đổi mật khẩu, đăng xuất (TCCN 12)', () => {
  it('mọi request cần phiên có Authorization, X-App-Version, X-Device-Fingerprint và trả đúng dữ liệu', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply(
      { kind: 'http', status: 200, body: ACCOUNT },
      { kind: 'http', status: 200, body: RENEWAL },
      { kind: 'http', status: 204 },
      { kind: 'http', status: 204 },
    );

    expect(await h.client.getAccount()).toEqual(ACCOUNT);
    expect(await h.client.getRenewalInfo()).toEqual(RENEWAL);
    await expect(
      h.client.changePassword({ currentPassword: 'cu-12345678', newPassword: 'moi-12345678' }),
    ).resolves.toBeUndefined();
    await h.client.logout();

    expect(h.server.requests.map((r) => [r.method, r.path])).toEqual([
      ['GET', '/account'],
      ['GET', '/renewal-info'],
      ['POST', '/auth/change-password'],
      ['POST', '/auth/logout'],
    ]);
    for (const request of h.server.requests) {
      expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.headers['x-app-version']).toBe(APP_VERSION);
      expect(request.headers['x-device-fingerprint']).toBe(FINGERPRINT);
    }
    expect(h.server.requests[2]?.body).toEqual({
      currentPassword: 'cu-12345678',
      newPassword: 'moi-12345678',
    });
    expect(h.server.requests[3]?.body).toBeUndefined();

    expect(await storeState(h.store)).toEqual(EMPTY_STORE);
    expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
  });

  it('getMeta công khai: không Authorization, vẫn có X-App-Version, X-Device-Fingerprint', async () => {
    const h = createHarness();
    h.server.reply({ kind: 'http', status: 200, body: META });
    expect(await h.client.getMeta()).toEqual(META);
    const [request] = h.server.requests;
    expect([request?.method, request?.path]).toEqual(['GET', '/meta']);
    expect(request?.headers.authorization).toBeUndefined();
    expect(request?.headers['x-app-version']).toBe(APP_VERSION);
    expect(request?.headers['x-device-fingerprint']).toBe(FINGERPRINT);
  });

  it('lỗi { error: { code, message } } thành LicenseClientError có code, message, status, details', async () => {
    const h = createHarness({ initial: loggedInStore() });
    const fields = [{ field: 'newPassword', message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' }];
    h.server.reply(
      errorReply(400, 'INVALID_CURRENT_PASSWORD', {}, 'Mật khẩu hiện tại không đúng.'),
      errorReply(400, 'VALIDATION_ERROR', { fields }, 'Dữ liệu không hợp lệ.'),
      errorReply(409, 'CONFLICT'),
      errorReply(403, 'MUST_CHANGE_PASSWORD'),
      errorReply(500, 'INTERNAL_ERROR'),
    );
    const input = { currentPassword: 'cu-12345678', newPassword: 'moi-12345678' };
    expect(await rejected(h.client.changePassword(input))).toMatchObject({
      code: 'INVALID_CURRENT_PASSWORD',
      message: 'Mật khẩu hiện tại không đúng.',
      status: 400,
    });
    expect(await rejected(h.client.changePassword(input))).toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
      details: { fields },
    });
    expect((await rejected(h.client.changePassword(input))).code).toBe('CONFLICT');
    expect((await rejected(h.client.getAccount())).code).toBe('MUST_CHANGE_PASSWORD');
    expect((await rejected(h.client.getRenewalInfo())).code).toBe('INTERNAL_ERROR');
    // Lỗi khác 401 không đụng store.
    expect((await storeState(h.store)).sessionToken).toBe(TOKEN);
    expect(h.states).toEqual([]);
  });

  it('401 ở getAccount: xóa dữ liệu cục bộ, phát loginRequired kèm mã rồi ném lỗi', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply(errorReply(401, 'DEVICE_REVOKED'));
    const error = await rejected(h.client.getAccount());
    expect([error.code, error.status]).toEqual(['DEVICE_REVOKED', 401]);
    expect(await storeState(h.store)).toEqual(EMPTY_STORE);
    expect(h.states).toEqual([{ type: 'loginRequired', code: 'DEVICE_REVOKED' }]);
  });

  it('lỗi mạng: NETWORK; 502 rỗng: NETWORK; 404 không đọc được: INVALID_RESPONSE; 200 không phải object: INVALID_RESPONSE', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply(
      { kind: 'networkError' },
      { kind: 'http', status: 502 },
      { kind: 'http', status: 404, text: 'Not Found' },
      { kind: 'http', status: 200, body: [1, 2] },
    );
    const codes: [string, number | null][] = [];
    for (let i = 0; i < 4; i += 1) {
      const error = await rejected(h.client.getAccount());
      codes.push([error.code, error.status]);
    }
    expect(codes).toEqual([
      ['NETWORK', null],
      ['NETWORK', 502],
      ['INVALID_RESPONSE', 404],
      ['INVALID_RESPONSE', 200],
    ]);
  });

  it('chưa đăng nhập: NOT_LOGGED_IN, không gửi request', async () => {
    const h = createHarness();
    expect((await rejected(h.client.getAccount())).code).toBe('NOT_LOGGED_IN');
    expect((await rejected(h.client.changePassword({ newPassword: 'moi-12345678' }))).code).toBe(
      'NOT_LOGGED_IN',
    );
    expect(h.server.requests).toHaveLength(0);
  });

  it.each([
    ['mất mạng', { kind: 'networkError' as const }],
    ['hết giờ chờ', { kind: 'timeout' as const }],
    ['401', errorReply(401, 'SESSION_REVOKED')],
    ['500', { kind: 'http' as const, status: 500 }],
  ])(
    'logout khi %s: vẫn xóa dữ liệu cục bộ, phát loginRequired, không ném',
    async (_name, reply) => {
      const h = createHarness({ initial: loggedInStore() });
      h.server.reply(reply);
      await expect(h.client.logout()).resolves.toBeUndefined();
      expect(h.server.requests.map((r) => r.path)).toEqual(['/auth/logout']);
      expect(await storeState(h.store)).toEqual(EMPTY_STORE);
      expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
    },
  );

  it('logout khi chưa có token: không gửi request, vẫn phát loginRequired', async () => {
    const h = createHarness();
    await h.client.logout();
    expect(h.server.requests).toHaveLength(0);
    expect(h.states).toEqual([{ type: 'loginRequired', code: null }]);
  });
});
