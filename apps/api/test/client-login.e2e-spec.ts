import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
  type ClientLoginResponse,
  ERROR_MESSAGES,
  ErrorCode,
  FINGERPRINT_MESSAGE,
  LICENSE_PAYLOAD_KEYS,
  type LicenseCheckResponse,
  type LicenseEnvelope,
  type LicensePayloadV1,
} from '@license-system/shared';
import type request from 'supertest';
import { hashSessionToken } from '../src/common/auth/client-request';
import { daysLeft, vnDate } from '../src/common/time/vnTime';
import type { Customer } from '../src/generated/prisma/client';
import { LoginAttemptsService } from '../src/modules/admin-auth/login-attempts.service';
import { ClientLoginAttempts } from '../src/modules/client-auth/client-login-attempts';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { NO_UPDATE } from './support/app-versions';
import {
  type ClientLoginOptions,
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  randomFingerprint,
  randomNonce,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import type { CreateCustomerInput } from './support/sales-data';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 2026-12-10 12:00 giờ VN. Đồng hồ của app chỉ đi khi test gọi `clock.advance`. */
const NOW = new Date('2026-12-10T05:00:00.000Z');
/** sha256 của "test": hex chữ thường 64 ký tự, có chữ cái (chữ hoa của nó khác nó). */
const FIXED_FINGERPRINT = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

/** JSON có BigInt (`LoginEvent.id`). */
function json(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
}

describe('Client login (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let ownerId: string;
  let publicKeys: Record<string, string>;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    ownerId = (await createAdminUser(prisma, { username: 'client.login.owner' })).id;
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
    await setLicenseSettings(prisma, {
      sessionPolicy: 'KICK_OLD',
      heartbeatIntervalMinutes: 5,
      offlineGraceHours: 24,
      warnDays: 2,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Khách đăng nhập được (mật khẩu mặc định), còn hạn 10 ngày tính từ giờ của app. */
  async function newCustomer(
    input: Partial<CreateCustomerInput> & { password?: string } = {},
  ): Promise<Customer> {
    return createLoginCustomer(prisma, {
      ownerId,
      expiresAt: new Date(clock.now().getTime() + 10 * DAY),
      ...input,
    });
  }

  /** Envelope xác minh được bằng khóa công khai của app, khóa đúng thứ tự 8.1; trả payload. */
  function verified(envelope: LicenseEnvelope): LicensePayloadV1 {
    expect(Object.keys(envelope)).toEqual(['kid', 'license', 'sig']);
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    return payload;
  }

  /** Đăng nhập thành công: 200 `{ sessionToken, mustChangePassword, envelope }`. */
  async function loginOk(
    call: request.Test,
  ): Promise<{ body: ClientLoginResponse; payload: LicensePayloadV1 }> {
    const res = await call;
    expect(res.status).toBe(200);
    const body = res.body as ClientLoginResponse;
    expect(Object.keys(body)).toEqual(['sessionToken', 'mustChangePassword', 'envelope']);
    expect(body.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    return { body, payload: verified(body.envelope) };
  }

  /** Lỗi đúng `{ error: { code, message, details } }`; trả `details`. */
  function expectError(
    res: request.Response,
    status: number,
    code: ErrorCode,
    message: string = ERROR_MESSAGES[code],
  ): Record<string, unknown> {
    expect(res.status).toBe(status);
    expect(Object.keys(res.body as object)).toEqual(['error']);
    const { error } = res.body as ErrorBody;
    expect(Object.keys(error)).toEqual(['code', 'message', 'details']);
    expect(error.code).toBe(code);
    expect(error.message).toBe(message);
    return error.details;
  }

  /** Lỗi không có envelope ở bất kỳ đâu trong body. */
  function expectPlainError(
    res: request.Response,
    status: number,
    code: ErrorCode,
    message?: string,
  ): Record<string, unknown> {
    const details = expectError(res, status, code, message);
    expect(JSON.stringify(res.body)).not.toContain('envelope');
    return details;
  }

  async function lastLoginEvent() {
    return prisma.loginEvent.findFirstOrThrow({ orderBy: { id: 'desc' } });
  }

  /** Các dòng `UsageDaily` của khách theo ngày. */
  async function usage(customer: Pick<Customer, 'id'>) {
    const rows = await prisma.usageDaily.findMany({
      where: { customerId: customer.id },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      sessions: row.sessions,
      minutes: row.minutes,
    }));
  }

  describe('login, check and heartbeat (TCCN 1)', () => {
    it('logs in with an uppercase username, records everything, and the token works for check and heartbeat', async () => {
      const k = await newCustomer({ username: 'khach.mot', maxDevices: 1 });
      const fingerprint = randomFingerprint();
      const nonce = randomNonce();
      const ip = '192.0.2.11';
      const loginAt = clock.now();

      const { body, payload } = await loginOk(
        clientLogin(app, {
          username: '  KHACH.MOT ',
          fingerprint,
          deviceName: 'Máy văn phòng',
          os: 'macOS 15.1',
          appVersion: '1.3.0',
          nonce,
          ip,
        }),
      );

      expect(body.mustChangePassword).toBe(false);
      const devices = await prisma.device.findMany({ where: { customerId: k.id } });
      const sessions = await prisma.clientSession.findMany({ where: { customerId: k.id } });
      expect(devices).toHaveLength(1);
      expect(sessions).toHaveLength(1);
      const [device] = devices;
      const [session] = sessions;
      expect(payload).toEqual({
        v: 1,
        status: 'ACTIVE',
        reason: null,
        customerId: k.id,
        customerCode: k.code,
        deviceId: device!.id,
        fingerprint,
        sessionId: session!.id,
        expiresAt: k.expiresAt!.toISOString(),
        daysLeft: daysLeft(k.expiresAt!, loginAt),
        warn: false,
        serverTime: loginAt.toISOString(),
        offlineValidUntil: new Date(loginAt.getTime() + 24 * HOUR).toISOString(),
        heartbeatSec: 300,
        nonce,
        update: NO_UPDATE,
        announcements: [],
      });
      expect(device).toMatchObject({
        fingerprintHash: fingerprint,
        name: 'Máy văn phòng',
        os: 'macOS 15.1',
        appVersion: '1.3.0',
        firstSeenAt: loginAt,
        lastSeenAt: loginAt,
        revokedAt: null,
      });
      expect(session).toMatchObject({
        deviceId: device!.id,
        tokenHash: hashSessionToken(body.sessionToken),
        startedAt: loginAt,
        lastHeartbeatAt: loginAt,
        endedAt: null,
        endReason: null,
        ip,
        appVersion: '1.3.0',
      });
      const row = await prisma.customer.findUniqueOrThrow({ where: { id: k.id } });
      expect(row.lastLoginAt).toEqual(loginAt);
      expect(await usage(k)).toEqual([{ date: vnDate(loginAt), sessions: 1, minutes: 0 }]);

      const events = await prisma.loginEvent.findMany({ where: { customerId: k.id } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        usernameAttempted: 'khach.mot',
        result: 'SUCCESS',
        reason: null,
        ip,
        deviceName: 'Máy văn phòng',
        fingerprintHash: fingerprint,
        os: 'macOS 15.1',
        appVersion: '1.3.0',
        createdAt: loginAt,
      });
      expect(json(events)).not.toContain(body.sessionToken);

      // Lần check kế tiếp bằng token vừa nhận, rồi heartbeat 5 phút sau.
      const call = { token: body.sessionToken, fingerprint, appVersion: '1.3.0' };
      const check = await clientLicenseCall(app, 'check', call).expect(200);
      expect(verified((check.body as LicenseCheckResponse).envelope)).toMatchObject({
        status: 'ACTIVE',
        customerId: k.id,
        sessionId: session!.id,
        deviceId: device!.id,
        fingerprint,
      });
      clock.advance(5 * MINUTE);
      const heartbeat = await clientLicenseCall(app, 'heartbeat', call).expect(200);
      expect(verified((heartbeat.body as LicenseCheckResponse).envelope)).toMatchObject({
        status: 'ACTIVE',
        sessionId: session!.id,
      });
      expect(await usage(k)).toEqual([{ date: vnDate(loginAt), sessions: 1, minutes: 5 }]);
    });

    it('counts a second login of the same VN day in UsageDaily.sessions', async () => {
      const k = await newCustomer({ maxDevices: 1 });
      const fingerprint = randomFingerprint();

      await loginOk(clientLogin(app, { username: k.username, fingerprint }));
      clock.advance(MINUTE);
      await loginOk(clientLogin(app, { username: k.username, fingerprint }));

      expect(await usage(k)).toEqual([{ date: vnDate(clock.now()), sessions: 2, minutes: 0 }]);
    });
  });

  describe('expired or never activated (TCCN 2)', () => {
    it('logs in with a token and an envelope EXPIRED / PENDING_PAYMENT without offline validity', async () => {
      const expired = await newCustomer({ expiresAt: new Date(clock.now().getTime() - DAY) });
      const pending = await newCustomer({ expiresAt: null });

      for (const [customer, status] of [
        [expired, 'EXPIRED'],
        [pending, 'PENDING_PAYMENT'],
      ] as const) {
        const { body, payload } = await loginOk(clientLogin(app, { username: customer.username }));

        expect(body.mustChangePassword).toBe(false);
        expect(payload).toMatchObject({ status, customerId: customer.id, offlineValidUntil: null });
        const session = await prisma.clientSession.findFirstOrThrow({
          where: { customerId: customer.id },
        });
        expect(session).toMatchObject({
          id: payload.sessionId,
          endedAt: null,
          tokenHash: hashSessionToken(body.sessionToken),
        });
      }
    });
  });

  describe('wrong credentials (TCCN 3)', () => {
    it('answers 401 INVALID_CREDENTIALS without an envelope for a wrong password and an unknown username', async () => {
      const k = await newCustomer();
      const devicesBefore = await prisma.device.count();
      const sessionsBefore = await prisma.clientSession.count();
      const eventsBefore = await prisma.loginEvent.count();

      const wrong = await clientLogin(app, { username: k.username, password: 'mat-khau-sai' });
      expect(expectPlainError(wrong, 401, ErrorCode.INVALID_CREDENTIALS)).toEqual({});
      expect(await lastLoginEvent()).toMatchObject({
        customerId: k.id,
        usernameAttempted: k.username,
        result: 'FAILED',
        reason: ErrorCode.INVALID_CREDENTIALS,
      });

      const unknown = await clientLogin(app, { username: 'Khong.Ton.Tai' });
      expect(expectPlainError(unknown, 401, ErrorCode.INVALID_CREDENTIALS)).toEqual({});
      expect(await lastLoginEvent()).toMatchObject({
        customerId: null,
        usernameAttempted: 'khong.ton.tai',
        result: 'FAILED',
        reason: ErrorCode.INVALID_CREDENTIALS,
      });

      expect(await prisma.loginEvent.count()).toBe(eventsBefore + 2);
      expect(await prisma.device.count()).toBe(devicesBefore);
      expect(await prisma.clientSession.count()).toBe(sessionsBefore);
      const row = await prisma.customer.findUniqueOrThrow({ where: { id: k.id } });
      expect(row.lastLoginAt).toBeNull();
    });
  });

  describe('locked or deleted (TCCN 9)', () => {
    it('answers 403 LOCKED / DELETED with a signed envelope of that status and no session', async () => {
      const l = await newCustomer({
        locked: true,
        lockedReason: 'Nợ tiền',
        lockedAt: new Date(clock.now().getTime() - HOUR),
      });
      const d = await newCustomer({ deletedAt: new Date(clock.now().getTime() - HOUR) });

      for (const [customer, code, message, reason] of [
        [l, ErrorCode.LOCKED, 'Tài khoản đã bị khóa: Nợ tiền. Liên hệ người bán.', 'Nợ tiền'],
        [d, ErrorCode.DELETED, 'Tài khoản không còn tồn tại.', null],
      ] as const) {
        const fingerprint = randomFingerprint();
        const nonce = randomNonce();

        const res = await clientLogin(app, { username: customer.username, fingerprint, nonce });

        const details = expectError(res, 403, code, message);
        expect(Object.keys(details)).toEqual(['envelope']);
        expect(verified(details.envelope as LicenseEnvelope)).toEqual({
          v: 1,
          status: code,
          reason,
          customerId: customer.id,
          customerCode: customer.code,
          deviceId: null,
          fingerprint,
          sessionId: null,
          expiresAt: customer.expiresAt!.toISOString(),
          daysLeft: daysLeft(customer.expiresAt!, clock.now()),
          warn: false,
          serverTime: clock.now().toISOString(),
          offlineValidUntil: null,
          heartbeatSec: 300,
          nonce,
          update: NO_UPDATE,
          announcements: [],
        });
        expect(await lastLoginEvent()).toMatchObject({
          customerId: customer.id,
          result: 'FAILED',
          reason: code,
          fingerprintHash: fingerprint,
        });
        expect(await prisma.device.count({ where: { customerId: customer.id } })).toBe(0);
        expect(await prisma.clientSession.count({ where: { customerId: customer.id } })).toBe(0);
      }
    });

    it('logs into the customer not deleted when a deleted one had the same username', async () => {
      const old = await newCustomer({
        username: 'dung.lai',
        deletedAt: new Date(clock.now().getTime() - DAY),
        password: 'mat-khau-cu',
      });
      const current = await newCustomer({ username: 'dung.lai' });

      const { payload } = await loginOk(clientLogin(app, { username: 'dung.lai' }));

      expect(payload).toMatchObject({ status: 'ACTIVE', customerId: current.id });
      const wrong = await clientLogin(app, { username: 'dung.lai', password: 'mat-khau-cu' });
      expectPlainError(wrong, 401, ErrorCode.INVALID_CREDENTIALS);
      expect(await lastLoginEvent()).toMatchObject({ customerId: current.id });
      expect(await prisma.clientSession.count({ where: { customerId: old.id } })).toBe(0);
    });
  });

  describe('temporary lock (TCCN 12)', () => {
    it('locks U from IP A after 5 wrong passwords for 15 minutes, not from IP B, not the web admin counter', async () => {
      const u = await newCustomer({ username: 'khach.khoa.tam' });
      const ipA = '192.0.2.21';
      const ipB = '192.0.2.22';
      // Một máy cho mọi lần (khách có `maxDevices` 1).
      const fingerprint = randomFingerprint();

      for (let i = 0; i < 5; i += 1) {
        const res = await clientLogin(app, { username: u.username, password: 'sai', ip: ipA });
        expectPlainError(res, 401, ErrorCode.INVALID_CREDENTIALS);
      }
      const blocked = await clientLogin(app, { username: 'KHACH.KHOA.TAM', fingerprint, ip: ipA });

      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        error: {
          code: 'RATE_LIMITED',
          message: 'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.',
          details: {},
        },
      });
      expect(CLIENT_LOGIN_RATE_LIMITED_MESSAGE).toBe(
        'Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút.',
      );
      expect(await lastLoginEvent()).toMatchObject({
        customerId: u.id,
        usernameAttempted: u.username,
        result: 'FAILED',
        reason: ErrorCode.RATE_LIMITED,
        ip: ipA,
      });
      expect(await prisma.clientSession.count({ where: { customerId: u.id } })).toBe(0);
      // Bộ đếm riêng của phần mềm: web admin không bị khóa với cùng username + IP.
      expect(app.get(ClientLoginAttempts).isLocked(u.username, ipA)).toBe(true);
      expect(app.get(LoginAttemptsService).isLocked(u.username, ipA)).toBe(false);
      expect(app.get(ClientLoginAttempts)).not.toBe(app.get(LoginAttemptsService));

      await loginOk(clientLogin(app, { username: u.username, fingerprint, ip: ipB }));

      clock.advance(15 * MINUTE);
      await loginOk(clientLogin(app, { username: u.username, fingerprint, ip: ipA }));
      expect(app.get(ClientLoginAttempts).isLocked(u.username, ipA)).toBe(false);
    }, 60_000);
  });

  describe('must change password (TCCN 13)', () => {
    it('logs in with mustChangePassword true, then check and heartbeat answer 403 MUST_CHANGE_PASSWORD', async () => {
      const k = await newCustomer();
      await prisma.customer.update({ where: { id: k.id }, data: { mustChangePassword: true } });
      const fingerprint = randomFingerprint();
      const loginAt = clock.now();

      const { body, payload } = await loginOk(
        clientLogin(app, { username: k.username, fingerprint }),
      );

      expect(body.mustChangePassword).toBe(true);
      expect(payload).toMatchObject({ status: 'ACTIVE', customerId: k.id });
      clock.advance(MINUTE);
      for (const mode of ['check', 'heartbeat'] as const) {
        const res = await clientLicenseCall(app, mode, { token: body.sessionToken, fingerprint });
        expectPlainError(res, 403, ErrorCode.MUST_CHANGE_PASSWORD);
        expect((res.body as ErrorBody).error.details).toEqual({});
      }
      // Guard chỉ chặn, không ghi: phiên vẫn mở, heartbeat không được tính.
      const session = await prisma.clientSession.findFirstOrThrow({ where: { customerId: k.id } });
      expect(session).toMatchObject({ endedAt: null, lastHeartbeatAt: loginAt });
      expect(await usage(k)).toEqual([{ date: vnDate(loginAt), sessions: 1, minutes: 0 }]);
    });
  });

  describe('fingerprint format (TCCN 14)', () => {
    it.each([
      ['uppercase', FIXED_FINGERPRINT.toUpperCase()],
      ['63 characters', FIXED_FINGERPRINT.slice(1)],
      ['a non-hex character', `${FIXED_FINGERPRINT.slice(1)}z`],
    ])(
      'rejects an %s fingerprint with 400 VALIDATION_ERROR on fingerprint, without a LoginEvent',
      async (_label, fingerprint) => {
        const k = await newCustomer();
        const eventsBefore = await prisma.loginEvent.count();

        const res = await clientLogin(app, { username: k.username, fingerprint });

        expect(expectPlainError(res, 400, ErrorCode.VALIDATION_ERROR)).toEqual({
          fields: [{ field: 'fingerprint', message: FINGERPRINT_MESSAGE }],
        });
        expect(await prisma.loginEvent.count()).toBe(eventsBefore);
        expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(0);
      },
    );

    it('accepts 64 lowercase hex characters and keeps them unchanged in the device and the envelope', async () => {
      const k = await newCustomer();

      const { payload } = await loginOk(
        clientLogin(app, { username: k.username, fingerprint: FIXED_FINGERPRINT }),
      );

      expect(payload.fingerprint).toBe(FIXED_FINGERPRINT);
      const device = await prisma.device.findFirstOrThrow({ where: { customerId: k.id } });
      expect(device.fingerprintHash).toBe(FIXED_FINGERPRINT);
    });
  });

  describe('invalid body', () => {
    it.each<[string, Partial<ClientLoginOptions>, string]>([
      ['a missing nonce', { nonce: null }, 'nonce'],
      ['a non-semver appVersion', { appVersion: '1.2' }, 'appVersion'],
      ['an empty deviceName', { deviceName: '' }, 'deviceName'],
      ['a missing username', { username: null }, 'username'],
      ['a missing password', { password: null }, 'password'],
      ['a missing fingerprint', { fingerprint: null }, 'fingerprint'],
      ['a missing os', { os: null }, 'os'],
      ['an os over 100 characters', { os: 'o'.repeat(101) }, 'os'],
    ])(
      'rejects %s with 400 VALIDATION_ERROR on that field, without a LoginEvent',
      async (_l, body, field) => {
        const k = await newCustomer();
        const eventsBefore = await prisma.loginEvent.count();

        const res = await clientLogin(app, { username: k.username, ...body });

        const details = expectPlainError(res, 400, ErrorCode.VALIDATION_ERROR) as {
          fields: { field: string }[];
        };
        expect(details.fields.map((f) => f.field)).toEqual([field]);
        expect(await prisma.loginEvent.count()).toBe(eventsBefore);
      },
    );

    it('accepts an empty os and stores it as null', async () => {
      const k = await newCustomer();

      await loginOk(clientLogin(app, { username: k.username, os: '' }));

      const device = await prisma.device.findFirstOrThrow({ where: { customerId: k.id } });
      expect(device.os).toBeNull();
      expect(await lastLoginEvent()).toMatchObject({ customerId: k.id, os: null });
    });
  });
});
