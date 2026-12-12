import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  ERROR_MESSAGES,
  ErrorCode,
  LICENSE_PAYLOAD_KEYS,
  type LicenseCheckResponse,
  type LicensePayloadV1,
} from '@license-system/shared';
import type request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { hashSessionToken } from '../src/common/auth/client-request';
import type { Customer, SessionEndReason } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { NO_UPDATE } from './support/app-versions';
import { CaptureStream, waitForLine } from './support/capture-stream';
import {
  DEFAULT_APP_VERSION,
  type OpenClientSessionInput,
  type OpenedClientSession,
  clientLicenseCall,
  nextClientIp,
  openClientSession,
  randomNonce,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import { type CreateCustomerInput, createCustomer } from './support/sales-data';
import { type ScopeActors, createScopeActors } from './support/scope-actors';

const SECOND = 1000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 2026-12-10 12:00 giờ VN. Đồng hồ của app đứng yên ở mốc này trong cả file. */
const NOW = new Date('2026-12-10T05:00:00.000Z');

/** 23:59:59 giờ VN của ngày VN `NOW` + `days` (hạn dùng như `computeNewExpiry` sinh ra). */
function endOfVnDayPlus(days: number): Date {
  return new Date(Date.UTC(2026, 11, 10 + days, 16, 59, 59));
}

describe('Client license check (e2e)', () => {
  const clock = new FakeClock(NOW);
  const stream = new CaptureStream();
  /** Mọi token đã gửi trong file, để kiểm tra log không chứa token hay sha256 của token. */
  const usedTokens: string[] = [];
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let publicKeys: Record<string, string>;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này đọc các dòng warn (TCCN 12).
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'warn';
    try {
      app = await createTestApp({ clock, logDestination: stream });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
  });

  afterAll(async () => {
    await app.close();
  });

  async function newCustomer(input: Partial<CreateCustomerInput> = {}): Promise<Customer> {
    return createCustomer(prisma, {
      ownerId: actors.staffA.id,
      expiresAt: endOfVnDayPlus(10),
      ...input,
    });
  }

  async function openSession(
    customer: Pick<Customer, 'id'>,
    input: Omit<OpenClientSessionInput, 'customerId'> = {},
  ): Promise<OpenedClientSession> {
    const opened = await openClientSession(prisma, { customerId: customer.id, ...input });
    usedTokens.push(opened.token);
    return opened;
  }

  /** Gọi thành công: 200, đúng một khóa `envelope`, chữ ký xác minh được; trả payload. */
  async function payloadOf(call: request.Test): Promise<LicensePayloadV1> {
    const res = await call.expect(200);
    const body = res.body as LicenseCheckResponse;
    expect(Object.keys(body)).toEqual(['envelope']);
    expect(Object.keys(body.envelope)).toEqual(['kid', 'license', 'sig']);
    expect(verifyEnvelope(body.envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(body.envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    return payload;
  }

  /** Lỗi không có envelope, đúng định dạng `{ error: { code, message, details } }`. */
  function expectError(res: request.Response, status: number, code: ErrorCode): void {
    expect(res.status).toBe(status);
    expect(Object.keys(res.body as object)).toEqual(['error']);
    expect((res.body as { error: { code: string } }).error.code).toBe(code);
    expect((res.body as { error: { message: string } }).error.message).toBe(ERROR_MESSAGES[code]);
    expect(JSON.stringify(res.body)).not.toContain('envelope');
  }

  /** Dòng log warn (level 40) cùng `requestId` với phản hồi (TCCN 12). */
  async function expectRejectionLog(
    res: request.Response,
    expected: Record<string, unknown>,
  ): Promise<void> {
    const requestId = res.headers['x-request-id'] as string;
    const line = await waitForLine(stream, (l) => l.requestId === requestId && l.level === 40);
    expect(line).toMatchObject({
      event: 'client_request_rejected',
      status: res.status,
      method: 'POST',
      ...expected,
    });
  }

  async function sessionEndedAt(opened: OpenedClientSession): Promise<Date | null> {
    const row = await prisma.clientSession.findUniqueOrThrow({ where: { id: opened.session.id } });
    return row.endedAt;
  }

  describe('check (TCCN 1, 11)', () => {
    it('returns a signed envelope v1 with every key of 8.1 for the session customer only', async () => {
      // Khách khác có phiên mở: envelope chỉ được mang dữ liệu của K.
      const other = await newCustomer();
      await openSession(other);
      const k = await newCustomer();
      const opened = await openSession(k);
      const nonce = randomNonce();

      const payload = await payloadOf(clientLicenseCall(app, 'check', { ...opened, nonce }));

      expect(payload).toEqual({
        v: 1,
        status: 'ACTIVE',
        reason: null,
        customerId: k.id,
        customerCode: k.code,
        deviceId: opened.device.id,
        fingerprint: opened.fingerprint,
        sessionId: opened.session.id,
        expiresAt: endOfVnDayPlus(10).toISOString(),
        daysLeft: 10,
        warn: false,
        serverTime: NOW.toISOString(),
        offlineValidUntil: new Date(NOW.getTime() + 24 * HOUR).toISOString(),
        heartbeatSec: 300,
        nonce,
        update: NO_UPDATE,
        announcements: [],
      });
    });

    it('answers heartbeat with the same shape', async () => {
      const k = await newCustomer();
      const opened = await openSession(k);
      const nonce = randomNonce();

      const payload = await payloadOf(clientLicenseCall(app, 'heartbeat', { ...opened, nonce }));

      expect(payload).toMatchObject({
        v: 1,
        status: 'ACTIVE',
        customerId: k.id,
        sessionId: opened.session.id,
        nonce,
        daysLeft: 10,
        heartbeatSec: 300,
        update: NO_UPDATE,
        announcements: [],
      });
    });

    it('derives heartbeatSec from the heartbeatIntervalMinutes setting', async () => {
      const opened = await openSession(await newCustomer());
      await setLicenseSettings(prisma, { heartbeatIntervalMinutes: 3 });
      try {
        const payload = await payloadOf(clientLicenseCall(app, 'check', opened));
        expect(payload.heartbeatSec).toBe(180);
      } finally {
        await setLicenseSettings(prisma, { heartbeatIntervalMinutes: 5 });
      }
    });
  });

  describe('offline validity (TCCN 2)', () => {
    it('is serverTime + offlineGraceHours, the expiry, or null', async () => {
      await setLicenseSettings(prisma, { offlineGraceHours: 24 });
      const tenDays = await openSession(await newCustomer());
      const threeHours = new Date(NOW.getTime() + 3 * HOUR);
      const soon = await openSession(await newCustomer({ expiresAt: threeHours }));
      const expired = await openSession(
        await newCustomer({ expiresAt: new Date(NOW.getTime() - HOUR) }),
      );

      const a = await payloadOf(clientLicenseCall(app, 'check', tenDays));
      const b = await payloadOf(clientLicenseCall(app, 'check', soon));
      const c = await payloadOf(clientLicenseCall(app, 'check', expired));

      expect(a.offlineValidUntil).toBe(
        new Date(new Date(a.serverTime).getTime() + 24 * HOUR).toISOString(),
      );
      expect(b).toMatchObject({ status: 'ACTIVE', offlineValidUntil: threeHours.toISOString() });
      expect(c).toMatchObject({ status: 'EXPIRED', offlineValidUntil: null });
    });
  });

  describe('status order (TCCN 3)', () => {
    it('gives DELETED, LOCKED with reason, EXPIRED, PENDING_PAYMENT, TRIAL with warn and keeps every session open', async () => {
      await setLicenseSettings(prisma, { warnDays: 2 });
      const deletedLocked = await openSession(
        await newCustomer({
          deletedAt: new Date(NOW.getTime() - HOUR),
          locked: true,
          lockedReason: 'Khóa trước khi xóa',
        }),
      );
      const lockedExpired = await openSession(
        await newCustomer({
          locked: true,
          lockedReason: 'Chưa thanh toán',
          expiresAt: new Date(NOW.getTime() - DAY),
        }),
      );
      const expired = await openSession(
        await newCustomer({ expiresAt: new Date(NOW.getTime() - SECOND) }),
      );
      const pending = await openSession(await newCustomer({ expiresAt: null }));
      const trial = await openSession(
        await newCustomer({ isTrial: true, expiresAt: endOfVnDayPlus(1) }),
      );

      const statuses: string[] = [];
      expect(await payloadOf(clientLicenseCall(app, 'check', deletedLocked))).toMatchObject({
        status: 'DELETED',
        reason: null,
        offlineValidUntil: null,
      });
      expect(await payloadOf(clientLicenseCall(app, 'check', lockedExpired))).toMatchObject({
        status: 'LOCKED',
        reason: 'Chưa thanh toán',
        offlineValidUntil: null,
      });
      expect(await payloadOf(clientLicenseCall(app, 'check', expired))).toMatchObject({
        status: 'EXPIRED',
        reason: null,
        offlineValidUntil: null,
      });
      expect(await payloadOf(clientLicenseCall(app, 'check', pending))).toMatchObject({
        status: 'PENDING_PAYMENT',
        expiresAt: null,
        daysLeft: null,
        warn: false,
        offlineValidUntil: null,
      });
      expect(await payloadOf(clientLicenseCall(app, 'heartbeat', trial))).toMatchObject({
        status: 'TRIAL',
        daysLeft: 1,
        warn: true,
      });
      for (const opened of [deletedLocked, lockedExpired, expired, pending, trial]) {
        statuses.push((await payloadOf(clientLicenseCall(app, 'check', opened))).status);
        expect(await sessionEndedAt(opened)).toBeNull();
      }
      expect(statuses).toEqual(['DELETED', 'LOCKED', 'EXPIRED', 'PENDING_PAYMENT', 'TRIAL']);
      expect(statuses).not.toContain('EXPIRING_SOON');
    });
  });

  describe('lock, delete and reset from the web admin (TCCN 4)', () => {
    it('reflects lock / unlock and delete in the envelope, and ends the reset session', async () => {
      const k = await newCustomer();
      const other = await newCustomer();
      const third = await newCustomer();
      const kSession = await openSession(k);
      const otherSession = await openSession(other);
      const thirdSession = await openSession(third);
      const staff = actors.asStaff(actors.staffA);

      await staff
        .post(`/api/admin/customers/${k.id}/lock`)
        .send({ reason: 'Chưa chuyển khoản' })
        .expect(200);
      expect(await payloadOf(clientLicenseCall(app, 'check', kSession))).toMatchObject({
        status: 'LOCKED',
        reason: 'Chưa chuyển khoản',
      });

      await staff.post(`/api/admin/customers/${k.id}/unlock`).expect(200);
      expect(await payloadOf(clientLicenseCall(app, 'check', kSession))).toMatchObject({
        status: 'ACTIVE',
        reason: null,
      });

      await staff.delete(`/api/admin/customers/${other.id}`).expect(204);
      expect(await payloadOf(clientLicenseCall(app, 'heartbeat', otherSession))).toMatchObject({
        status: 'DELETED',
        customerId: other.id,
      });

      await staff.post(`/api/admin/customers/${third.id}/reset-password`).expect(200);
      for (const mode of ['check', 'heartbeat'] as const) {
        const res = await clientLicenseCall(app, mode, thirdSession);
        expectError(res, 401, ErrorCode.PASSWORD_RESET);
      }

      expect(await sessionEndedAt(kSession)).toBeNull();
      expect(await sessionEndedAt(otherSession)).toBeNull();
      expect(await sessionEndedAt(thirdSession)).not.toBeNull();
    });
  });

  describe('ended sessions (TCCN 5, 12)', () => {
    const ENDED_AT = new Date(NOW.getTime() - HOUR);
    const ended = (endReason: SessionEndReason) => ({ endedAt: ENDED_AT, endReason });

    it.each<[string, ErrorCode, Omit<OpenClientSessionInput, 'customerId'>]>([
      ['DEVICE_REVOKED', ErrorCode.DEVICE_REVOKED, ended('DEVICE_REVOKED')],
      ['PASSWORD_RESET', ErrorCode.PASSWORD_RESET, ended('PASSWORD_RESET')],
      ['KICKED_BY_NEW_LOGIN', ErrorCode.SESSION_REVOKED, ended('KICKED_BY_NEW_LOGIN')],
      ['LOGOUT', ErrorCode.SESSION_REVOKED, ended('LOGOUT')],
      ['REVOKED_BY_ADMIN', ErrorCode.SESSION_REVOKED, ended('REVOKED_BY_ADMIN')],
      [
        'an open session on a revoked device',
        ErrorCode.DEVICE_REVOKED,
        { deviceRevokedAt: ENDED_AT },
      ],
    ])('rejects %s with 401 %s on check and heartbeat, and logs it', async (_l, code, input) => {
      const customer = await newCustomer();
      const opened = await openSession(customer, input);

      for (const mode of ['check', 'heartbeat'] as const) {
        const ip = nextClientIp();
        const res = await clientLicenseCall(app, mode, { ...opened, ip, appVersion: '1.4.0' });

        expectError(res, 401, code);
        expect(res.body).toEqual({
          error: { code, message: ERROR_MESSAGES[code], details: {} },
        });
        await expectRejectionLog(res, {
          code,
          path: `/api/client/license/${mode}`,
          sessionId: opened.session.id,
          customerId: customer.id,
          ip,
          fingerprint: opened.fingerprint,
          appVersion: '1.4.0',
        });
      }
    });
  });

  describe('wrong device and invalid headers (TCCN 6, 12)', () => {
    it('rejects another valid fingerprint with 401 SESSION_REVOKED and keeps the session open', async () => {
      const customer = await newCustomer();
      const opened = await openSession(customer);
      const otherFingerprint = 'f'.repeat(64);
      const ip = nextClientIp();

      const res = await clientLicenseCall(app, 'check', {
        ...opened,
        fingerprint: otherFingerprint,
        ip,
      });

      expectError(res, 401, ErrorCode.SESSION_REVOKED);
      await expectRejectionLog(res, {
        code: ErrorCode.SESSION_REVOKED,
        sessionId: opened.session.id,
        customerId: customer.id,
        ip,
        fingerprint: otherFingerprint,
        appVersion: DEFAULT_APP_VERSION,
      });
      expect(await sessionEndedAt(opened)).toBeNull();
      await payloadOf(clientLicenseCall(app, 'check', opened));
    });

    it.each<[string, { fingerprint?: string | null; appVersion?: string | null }, string[]]>([
      ['a missing fingerprint', { fingerprint: null }, ['X-Device-Fingerprint']],
      ['an uppercase fingerprint', { fingerprint: 'A'.repeat(64) }, ['X-Device-Fingerprint']],
      ['a 63-character fingerprint', { fingerprint: 'a'.repeat(63) }, ['X-Device-Fingerprint']],
      ['a missing X-App-Version', { appVersion: null }, ['X-App-Version']],
      ['a non-semver X-App-Version', { appVersion: 'v1.2' }, ['X-App-Version']],
      [
        'both headers invalid',
        { fingerprint: 'xyz', appVersion: '1.2' },
        ['X-Device-Fingerprint', 'X-App-Version'],
      ],
    ])('rejects %s with 400 VALIDATION_ERROR on the header', async (_l, headers, fields) => {
      const customer = await newCustomer();
      const opened = await openSession(customer);
      const ip = nextClientIp();

      const res = await clientLicenseCall(app, 'heartbeat', { ...opened, ...headers, ip });

      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      const details = (res.body as { error: { details: { fields: { field: string }[] } } }).error
        .details;
      expect(details.fields.map((f) => f.field)).toEqual(fields);
      await expectRejectionLog(res, {
        code: ErrorCode.VALIDATION_ERROR,
        sessionId: opened.session.id,
        customerId: customer.id,
        ip,
        fingerprint: headers.fingerprint === undefined ? opened.fingerprint : headers.fingerprint,
        appVersion: headers.appVersion === undefined ? DEFAULT_APP_VERSION : headers.appVersion,
      });
      expect(await sessionEndedAt(opened)).toBeNull();
    });
  });

  describe('tokens (TCCN 11)', () => {
    it.each([
      ['no Authorization header', () => null],
      ['an unknown token', () => 'unknown-token-0123456789abcdefghijklmnop'],
      ['a valid web admin access token', () => app.get(AccessTokenService).sign(actors.admin.id)],
    ])('rejects %s with 401 SESSION_REVOKED', async (_l, tokenOf) => {
      const opened = await openSession(await newCustomer());
      const token = tokenOf();
      if (token !== null) usedTokens.push(token);
      const ip = nextClientIp();

      const res = await clientLicenseCall(app, 'check', { ...opened, token, ip });

      expectError(res, 401, ErrorCode.SESSION_REVOKED);
      await expectRejectionLog(res, {
        code: ErrorCode.SESSION_REVOKED,
        sessionId: null,
        customerId: null,
        ip,
        fingerprint: opened.fingerprint,
      });
    });
  });

  describe('body', () => {
    it.each([
      ['a missing nonce', null],
      ['a 21-character nonce', 'abcdefghijklmnopqrstA'],
      ['a padded nonce', 'abcdefghijklmnopqrstA='],
      ['a nonce ending outside [AQgw]', 'abcdefghijklmnopqrstuB'],
    ])('rejects %s with 400 VALIDATION_ERROR on nonce', async (_l, nonce) => {
      const opened = await openSession(await newCustomer());

      const res = await clientLicenseCall(app, 'check', { ...opened, nonce });

      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      const fields = (res.body as { error: { details: { fields: { field: string }[] } } }).error
        .details.fields;
      expect(fields.map((f) => f.field)).toEqual(['nonce']);
    });
  });

  describe('log hygiene (TCCN 12)', () => {
    it('never writes a session token or its hash in any log line', async () => {
      // Tự tạo các lần bị từ chối (chạy riêng vẫn có log); `usedTokens` gồm cả token của test trước.
      const ended = await openSession(await newCustomer(), {
        endedAt: new Date(NOW.getTime() - HOUR),
        endReason: 'LOGOUT',
      });
      const open = await openSession(await newCustomer());
      const unknownToken = `unknown-${randomNonce()}`;
      usedTokens.push(unknownToken);
      const rejected = [
        await clientLicenseCall(app, 'check', ended),
        await clientLicenseCall(app, 'heartbeat', { ...open, fingerprint: 'e'.repeat(64) }),
        await clientLicenseCall(app, 'check', { ...open, appVersion: 'v1' }),
        await clientLicenseCall(app, 'check', { ...open, token: unknownToken }),
      ];
      for (const res of rejected) {
        const requestId = res.headers['x-request-id'] as string;
        await waitForLine(stream, (l) => l.requestId === requestId && l.level === 40);
      }

      const lines = stream.rawLines();
      expect(lines.some((line) => line.includes('client_request_rejected'))).toBe(true);
      expect(usedTokens.length).toBeGreaterThanOrEqual(3);
      for (const token of usedTokens) {
        const hash = hashSessionToken(token);
        for (const line of lines) {
          expect(line).not.toContain(token);
          expect(line).not.toContain(hash);
        }
      }
    });
  });
});
