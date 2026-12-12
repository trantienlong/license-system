import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type ClientLoginResponse,
  ERROR_MESSAGES,
  ErrorCode,
  LICENSE_PAYLOAD_KEYS,
  type LicenseCheckResponse,
  type LicenseEnvelope,
  type LicensePayloadV1,
} from '@license-system/shared';
import type request from 'supertest';
import type { Customer } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import {
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  randomFingerprint,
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

interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

interface LoggedIn {
  body: ClientLoginResponse;
  payload: LicensePayloadV1;
}

describe('Client login: devices, sessions, trial (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let ownerId: string;
  let publicKeys: Record<string, string>;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    ownerId = (await createAdminUser(prisma, { username: 'client.devices.owner' })).id;
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
    await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD', heartbeatIntervalMinutes: 5 });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Khách đăng nhập được (mật khẩu mặc định), còn hạn 10 ngày tính từ giờ của app. */
  async function newCustomer(input: Partial<CreateCustomerInput> = {}): Promise<Customer> {
    return createLoginCustomer(prisma, {
      ownerId,
      expiresAt: new Date(clock.now().getTime() + 10 * DAY),
      ...input,
    });
  }

  function login(
    customer: Pick<Customer, 'username'>,
    fingerprint: string,
    deviceName = 'Máy thử',
  ): request.Test {
    return clientLogin(app, { username: customer.username, fingerprint, deviceName });
  }

  /** Envelope xác minh được bằng khóa công khai của app, khóa đúng thứ tự 8.1; trả payload. */
  function verified(envelope: LicenseEnvelope): LicensePayloadV1 {
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    return payload;
  }

  async function loginOk(call: request.Test): Promise<LoggedIn> {
    const res = await call;
    expect(res.status).toBe(200);
    const body = res.body as ClientLoginResponse;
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
    expect(error.code).toBe(code);
    expect(error.message).toBe(message);
    return error.details;
  }

  /**
   * Dữ liệu mà một lần đăng nhập có thể ghi (TCCN 10): thiết bị (kể cả `revokedAt`, `lastSeenAt`,
   * tên), mọi phiên, toàn bảng `TrialDeviceUsage`, `lastLoginAt`, `UsageDaily`, số `LoginEvent`.
   */
  async function snapshot(customerIds: string[]) {
    const where = { customerId: { in: customerIds } };
    const [devices, sessions, trialUsages, customers, usage, loginEvents] = await Promise.all([
      prisma.device.findMany({ where, orderBy: { id: 'asc' } }),
      prisma.clientSession.findMany({ where, orderBy: { id: 'asc' } }),
      prisma.trialDeviceUsage.findMany({ orderBy: { fingerprintHash: 'asc' } }),
      prisma.customer.findMany({
        where: { id: { in: customerIds } },
        orderBy: { id: 'asc' },
        select: { id: true, lastLoginAt: true },
      }),
      prisma.usageDaily.findMany({ where, orderBy: [{ customerId: 'asc' }, { date: 'asc' }] }),
      prisma.loginEvent.count(),
    ]);
    return { devices, sessions, trialUsages, customers, usage, loginEvents };
  }

  /**
   * Gửi một lần đăng nhập phải bị từ chối và kiểm TCCN 10: không gì đổi ngoài đúng một `LoginEvent`
   * FAILED mới với `reason` = mã lỗi. Trả phản hồi để kiểm tiếp.
   */
  async function rejected(
    customer: Pick<Customer, 'id'>,
    call: request.Test,
    code: ErrorCode,
    watched: string[] = [customer.id],
  ): Promise<request.Response> {
    const before = await snapshot(watched);
    const res = await call;
    expect((res.body as ErrorBody).error?.code).toBe(code);
    const after = await snapshot(watched);
    expect({ ...after, loginEvents: 0 }).toEqual({ ...before, loginEvents: 0 });
    expect(after.loginEvents).toBe(before.loginEvents + 1);
    const event = await prisma.loginEvent.findFirstOrThrow({ orderBy: { id: 'desc' } });
    expect(event).toMatchObject({ customerId: customer.id, result: 'FAILED', reason: code });
    return res;
  }

  async function deviceOf(customer: Pick<Customer, 'id'>, fingerprint: string) {
    return prisma.device.findUniqueOrThrow({
      where: {
        customerId_fingerprintHash: { customerId: customer.id, fingerprintHash: fingerprint },
      },
    });
  }

  /** Thu hồi thiết bị thẳng qua Prisma (gỡ máy từ web admin: Story 3.7). */
  async function revoke(deviceId: string): Promise<void> {
    await prisma.device.update({
      where: { id: deviceId },
      data: { revokedAt: clock.now(), revokedById: ownerId },
    });
  }

  async function openSessionIds(customer: Pick<Customer, 'id'>): Promise<string[]> {
    const rows = await prisma.clientSession.findMany({
      where: { customerId: customer.id, endedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async function sessionOf(loggedIn: LoggedIn) {
    return prisma.clientSession.findUniqueOrThrow({ where: { id: loggedIn.payload.sessionId! } });
  }

  describe('device limit (TCCN 4, 10)', () => {
    it('rejects a third device with 403 DEVICE_LIMIT listing the devices in use, then lets a known device in', async () => {
      const k = await newCustomer({ maxDevices: 2 });
      const [m1, m2, m3] = [randomFingerprint(), randomFingerprint(), randomFingerprint()];
      const t1 = clock.now();
      await loginOk(login(k, m1, 'Máy 1'));
      clock.advance(MINUTE);
      const t2 = clock.now();
      await loginOk(login(k, m2, 'Máy 2'));
      clock.advance(MINUTE);

      const res = await rejected(k, login(k, m3, 'Máy 3'), ErrorCode.DEVICE_LIMIT);

      const details = expectError(
        res,
        403,
        ErrorCode.DEVICE_LIMIT,
        'Tài khoản đang dùng trên tối đa 2 máy: Máy 2, Máy 1. Liên hệ người bán để gỡ bớt máy.',
      );
      expect(Object.keys(details)).toEqual(['devices', 'envelope']);
      expect(details.devices).toEqual([
        { name: 'Máy 2', lastSeenAt: t2.toISOString() },
        { name: 'Máy 1', lastSeenAt: t1.toISOString() },
      ]);
      expect(verified(details.envelope as LicenseEnvelope)).toMatchObject({
        status: 'DEVICE_LIMIT',
        reason: null,
        customerId: k.id,
        sessionId: null,
        deviceId: null,
        fingerprint: m3,
        expiresAt: k.expiresAt!.toISOString(),
        offlineValidUntil: null,
      });

      const again = await loginOk(login(k, m1, 'Máy 1'));
      expect(again.payload.deviceId).toBe((await deviceOf(k, m1)).id);
      expect(await prisma.device.count({ where: { customerId: k.id, revokedAt: null } })).toBe(2);
      expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(2);
    });
  });

  describe('revoked device (TCCN 5, 10)', () => {
    it('keeps a revoked device revoked without a free slot, then un-revokes it once a slot frees up', async () => {
      const k = await newCustomer({ maxDevices: 1 });
      const [m1, m2] = [randomFingerprint(), randomFingerprint()];
      await loginOk(login(k, m1, 'Máy 1'));
      const d1 = await deviceOf(k, m1);
      await revoke(d1.id);
      clock.advance(MINUTE);
      await loginOk(login(k, m2, 'Máy 2'));
      const d2 = await deviceOf(k, m2);
      clock.advance(MINUTE);

      const res = await rejected(k, login(k, m1, 'Máy 1'), ErrorCode.DEVICE_LIMIT);

      const details = expectError(
        res,
        403,
        ErrorCode.DEVICE_LIMIT,
        'Tài khoản đang dùng trên tối đa 1 máy: Máy 2. Liên hệ người bán để gỡ bớt máy.',
      );
      expect(details.devices).toEqual([{ name: 'Máy 2', lastSeenAt: d2.lastSeenAt.toISOString() }]);
      expect((await deviceOf(k, m1)).revokedAt).not.toBeNull();

      await revoke(d2.id);
      clock.advance(MINUTE);
      const back = await loginOk(login(k, m1, 'Máy 1 mới'));

      expect(back.payload.deviceId).toBe(d1.id);
      expect(await deviceOf(k, m1)).toMatchObject({
        id: d1.id,
        revokedAt: null,
        revokedById: null,
        name: 'Máy 1 mới',
        lastSeenAt: clock.now(),
        firstSeenAt: d1.firstSeenAt,
      });
      expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(2);
      expect(await prisma.device.count({ where: { customerId: k.id, revokedAt: null } })).toBe(1);
    });
  });

  describe('KICK_OLD (TCCN 6)', () => {
    it('ends the open session of the first device; the next check gets 401, another customer keeps theirs', async () => {
      await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD' });
      const k = await newCustomer({ maxDevices: 2 });
      const other = await newCustomer();
      const [m1, m2, mOther] = [randomFingerprint(), randomFingerprint(), randomFingerprint()];
      const p1 = await loginOk(login(k, m1));
      const pOther = await loginOk(login(other, mOther));
      clock.advance(MINUTE);

      const p2 = await loginOk(login(k, m2));

      const res = await clientLicenseCall(app, 'check', {
        token: p1.body.sessionToken,
        fingerprint: m1,
      });
      expect(res.body).toEqual({
        error: {
          code: 'SESSION_REVOKED',
          message: ERROR_MESSAGES.SESSION_REVOKED,
          details: {},
        },
      });
      expect(res.status).toBe(401);
      expect(await sessionOf(p1)).toMatchObject({
        endedAt: clock.now(),
        endReason: 'KICKED_BY_NEW_LOGIN',
      });
      expect(await openSessionIds(k)).toEqual([p2.payload.sessionId]);
      expect((await sessionOf(pOther)).endedAt).toBeNull();
      const check = await clientLicenseCall(app, 'check', {
        token: pOther.body.sessionToken,
        fingerprint: mOther,
      }).expect(200);
      expect(verified((check.body as LicenseCheckResponse).envelope).customerId).toBe(other.id);
    });
  });

  describe('REJECT_NEW', () => {
    beforeAll(async () => {
      await setLicenseSettings(prisma, {
        sessionPolicy: 'REJECT_NEW',
        heartbeatIntervalMinutes: 5,
      });
    });

    afterAll(async () => {
      await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD' });
    });

    it('answers 409 while the other device heartbeats, then lets the new one in and kicks the silent session (TCCN 7, 10)', async () => {
      const k = await newCustomer({ maxDevices: 2 });
      const [m1, m2] = [randomFingerprint(), randomFingerprint()];
      const p1 = await loginOk(login(k, m1));
      clock.advance(2 * MINUTE);
      await clientLicenseCall(app, 'heartbeat', {
        token: p1.body.sessionToken,
        fingerprint: m1,
      }).expect(200);
      clock.advance(3 * MINUTE);

      const res = await rejected(k, login(k, m2), ErrorCode.SESSION_ACTIVE_ELSEWHERE);

      expect(expectError(res, 409, ErrorCode.SESSION_ACTIVE_ELSEWHERE)).toEqual({});
      expect(JSON.stringify(res.body)).not.toContain('envelope');
      expect((await sessionOf(p1)).endedAt).toBeNull();

      // Heartbeat cuối của P1 cách 11 phút (> 2 × 5 phút).
      clock.advance(8 * MINUTE);
      const p2 = await loginOk(login(k, m2));

      expect(await sessionOf(p1)).toMatchObject({
        endedAt: clock.now(),
        endReason: 'KICKED_BY_NEW_LOGIN',
      });
      expect(await openSessionIds(k)).toEqual([p2.payload.sessionId]);
    });

    it('lets the same device log in again while its own session is recent, ending that session (Open question (a))', async () => {
      const k = await newCustomer({ maxDevices: 1 });
      const m1 = randomFingerprint();
      const p1 = await loginOk(login(k, m1));
      clock.advance(MINUTE);

      const p2 = await loginOk(login(k, m1));

      expect(p2.payload.deviceId).toBe(p1.payload.deviceId);
      expect(await sessionOf(p1)).toMatchObject({
        endedAt: clock.now(),
        endReason: 'KICKED_BY_NEW_LOGIN',
      });
      expect(await openSessionIds(k)).toEqual([p2.payload.sessionId]);
      expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(1);
    });
  });

  describe('trial once per device (TCCN 8, 10)', () => {
    it('rejects another trial customer on the same device with 403 TRIAL_USED_ON_DEVICE; T1 and a paying customer get in', async () => {
      const t1 = await newCustomer({
        isTrial: true,
        expiresAt: new Date(clock.now().getTime() + 3 * DAY),
      });
      const t2 = await newCustomer({
        isTrial: true,
        expiresAt: new Date(clock.now().getTime() + 3 * DAY),
      });
      const expiredTrial = await newCustomer({
        isTrial: true,
        expiresAt: new Date(clock.now().getTime() - DAY),
      });
      // Khách trả phí đăng nhập trên F rồi trên một máy khác: cần 2 suất.
      const k = await newCustomer({ maxDevices: 2 });
      const f = randomFingerprint();
      const firstUsedAt = clock.now();
      await loginOk(login(t1, f));
      const usageOfF = () => prisma.trialDeviceUsage.findMany({ where: { fingerprintHash: f } });
      expect(await usageOfF()).toEqual([{ fingerprintHash: f, customerId: t1.id, firstUsedAt }]);
      clock.advance(MINUTE);

      for (const trial of [t2, expiredTrial]) {
        const res = await rejected(trial, login(trial, f), ErrorCode.TRIAL_USED_ON_DEVICE);

        const details = expectError(res, 403, ErrorCode.TRIAL_USED_ON_DEVICE);
        expect(ERROR_MESSAGES.TRIAL_USED_ON_DEVICE).toBe(
          'Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục.',
        );
        expect(Object.keys(details)).toEqual(['envelope']);
        expect(verified(details.envelope as LicenseEnvelope)).toMatchObject({
          status: 'TRIAL_USED_ON_DEVICE',
          customerId: trial.id,
          fingerprint: f,
          sessionId: null,
          deviceId: null,
          offlineValidUntil: null,
        });
      }

      await loginOk(login(t1, f));
      await loginOk(login(k, f));
      expect(await usageOfF()).toEqual([{ fingerprintHash: f, customerId: t1.id, firstUsedAt }]);

      // Chỉ khách dùng thử mới ghi `TrialDeviceUsage`.
      const g = randomFingerprint();
      await loginOk(login(k, g));
      expect(await prisma.trialDeviceUsage.count({ where: { fingerprintHash: g } })).toBe(0);
    });

    it('lets exactly one of two trial customers in when they log in on a new device at the same time', async () => {
      for (let round = 0; round < 5; round += 1) {
        const a = await newCustomer({ isTrial: true });
        const b = await newCustomer({ isTrial: true });
        const f = randomFingerprint();

        const responses = await Promise.all([login(a, f), login(b, f)]);

        expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
        const loser = responses.find((r) => r.status === 403)!;
        expect((loser.body as ErrorBody).error.code).toBe(ErrorCode.TRIAL_USED_ON_DEVICE);
        const usage = await prisma.trialDeviceUsage.findMany({ where: { fingerprintHash: f } });
        expect(usage).toHaveLength(1);
        const winner = usage[0]!.customerId;
        expect(await prisma.clientSession.count({ where: { customerId: winner } })).toBe(1);
        const loserId = winner === a.id ? b.id : a.id;
        expect(await prisma.clientSession.count({ where: { customerId: loserId } })).toBe(0);
        expect(await prisma.device.count({ where: { customerId: loserId } })).toBe(0);
      }
    }, 60_000);
  });

  describe('locked or deleted (TCCN 9, 10)', () => {
    it('rejects them without touching their device or open session', async () => {
      const l = await newCustomer();
      const d = await newCustomer();
      const [fl, fd] = [randomFingerprint(), randomFingerprint()];
      await loginOk(login(l, fl));
      await loginOk(login(d, fd));
      await prisma.customer.update({
        where: { id: l.id },
        data: { locked: true, lockedReason: 'Nợ tiền', lockedAt: clock.now() },
      });
      await prisma.customer.update({ where: { id: d.id }, data: { deletedAt: clock.now() } });
      clock.advance(MINUTE);

      const locked = await rejected(l, login(l, fl), ErrorCode.LOCKED, [l.id, d.id]);
      expect(
        expectError(
          locked,
          403,
          ErrorCode.LOCKED,
          'Tài khoản đã bị khóa: Nợ tiền. Liên hệ người bán.',
        ),
      ).toHaveProperty('envelope');
      const deleted = await rejected(d, login(d, fd), ErrorCode.DELETED, [l.id, d.id]);
      expect(expectError(deleted, 403, ErrorCode.DELETED)).toHaveProperty('envelope');

      expect(await openSessionIds(l)).toHaveLength(1);
      expect(await openSessionIds(d)).toHaveLength(1);
    });
  });

  describe('parallel logins (TCCN 11)', () => {
    it('lets exactly one of two new devices in, 20 rounds in a row', async () => {
      for (let round = 0; round < 20; round += 1) {
        const k = await newCustomer({ maxDevices: 1 });

        const responses = await Promise.all([
          login(k, randomFingerprint()),
          login(k, randomFingerprint()),
        ]);

        const statuses = responses.map((r) => r.status).sort();
        expect({ round, statuses }).toEqual({ round, statuses: [200, 403] });
        const loser = responses.find((r) => r.status === 403)!;
        expect((loser.body as ErrorBody).error.code).toBe(ErrorCode.DEVICE_LIMIT);
        expect(await prisma.device.count({ where: { customerId: k.id, revokedAt: null } })).toBe(1);
        expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(1);
        expect(await openSessionIds(k)).toHaveLength(1);
      }
    }, 120_000);
  });
});
