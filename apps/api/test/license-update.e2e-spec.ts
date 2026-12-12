import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  APP_VERSION_MESSAGE,
  type AppSettings,
  type ClientLoginResponse,
  ERROR_MESSAGES,
  ErrorCode,
  LICENSE_PAYLOAD_KEYS,
  LICENSE_UPDATE_KEYS,
  type LicenseCheckResponse,
  type LicenseEnvelope,
  type LicensePayloadV1,
  type LicenseStatus,
  type LicenseUpdateInfo,
} from '@license-system/shared';
import type request from 'supertest';
import type { Customer } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { NO_UPDATE, createAppVersion, downloadUrlOf, setAppSettings } from './support/app-versions';
import { CaptureStream, waitForLine } from './support/capture-stream';
import {
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  nextClientIp,
  openClientSession,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import type { CreateCustomerInput } from './support/sales-data';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 2026-12-10 12:00 giờ VN. Đồng hồ của app đứng yên ở mốc này trong cả file. */
const NOW = new Date('2026-12-10T05:00:00.000Z');
const NOTES_140 = 'Sửa lỗi xuất video.';
/** Số lớn hơn `Number.MAX_SAFE_INTEGER`: gói `semver` ném lỗi nếu lọt tới service. */
const HUGE_VERSION = '9007199254740992.0.0';

type Mode = 'check' | 'heartbeat';
const MODES: readonly Mode[] = ['check', 'heartbeat'];

interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

describe('License update block and UPDATE_REQUIRED (e2e)', () => {
  const clock = new FakeClock(NOW);
  const stream = new CaptureStream();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let ownerId: string;
  let publicKeys: Record<string, string>;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này đọc dòng warn của lỗi header.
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
    ownerId = (await createAdminUser(prisma, { username: 'license.update.owner' })).id;
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
    await setLicenseSettings(prisma, {
      sessionPolicy: 'KICK_OLD',
      heartbeatIntervalMinutes: 5,
      offlineGraceHours: 24,
      warnDays: 2,
    });
  });

  // Mỗi test tự đặt danh sách phiên bản và cấu hình `app` (DB chỉ reset theo file).
  beforeEach(async () => {
    await prisma.appVersion.deleteMany();
    await prisma.setting.deleteMany({ where: { key: 'app' } });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Tạo các phiên bản (bản `1.4.0` có ghi chú) rồi chọn bản mới nhất / tối thiểu. */
  async function configure(versions: readonly string[], value: AppSettings): Promise<void> {
    for (const version of versions) {
      await createAppVersion(prisma, {
        version,
        releaseNotes: version === '1.4.0' ? NOTES_140 : null,
      });
    }
    await setAppSettings(prisma, value);
  }

  /**
   * Khách đăng nhập được, mặc định còn hạn 10 ngày. Mỗi lần `call` mở phiên trên một máy mới, nên
   * cho nhiều máy để lần đăng nhập sau đó không gặp `DEVICE_LIMIT`.
   */
  function newCustomer(input: Partial<CreateCustomerInput> = {}): Promise<Customer> {
    return createLoginCustomer(prisma, {
      ownerId,
      expiresAt: new Date(NOW.getTime() + 10 * DAY),
      maxDevices: 10,
      ...input,
    });
  }

  /** Envelope xác minh được bằng khóa công khai của app, khóa đúng thứ tự 8.1; trả payload. */
  function verified(envelope: LicenseEnvelope): LicensePayloadV1 {
    expect(Object.keys(envelope)).toEqual(['kid', 'license', 'sig']);
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    expect(Object.keys(payload.update)).toEqual([...LICENSE_UPDATE_KEYS]);
    return payload;
  }

  /** check / heartbeat thành công (200, một khóa `envelope`); trả payload đã xác minh. */
  async function payloadOf(call: request.Test): Promise<LicensePayloadV1> {
    const res = await call;
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object)).toEqual(['envelope']);
    return verified((res.body as LicenseCheckResponse).envelope);
  }

  /** Mở phiên cho khách rồi gọi check hoặc heartbeat với `X-App-Version` là `appVersion`. */
  async function call(customer: Customer, mode: Mode, appVersion: string) {
    const opened = await openClientSession(prisma, { customerId: customer.id });
    return payloadOf(clientLicenseCall(app, mode, { ...opened, appVersion }));
  }

  describe('update block (TCCN 3)', () => {
    it('tells 1.3.0 an update is available and 1.4.0 that it is up to date, both ACTIVE', async () => {
      await configure(['1.2.0', '1.4.0'], { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      const customer = await newCustomer();
      const update13: LicenseUpdateInfo = {
        required: false,
        available: true,
        latest: '1.4.0',
        min: '1.2.0',
        url: downloadUrlOf('1.4.0'),
        notes: NOTES_140,
      };

      for (const mode of MODES) {
        const older = await call(customer, mode, '1.3.0');
        expect(older).toMatchObject({ status: 'ACTIVE', update: update13 });
        expect(older.offlineValidUntil).not.toBeNull();

        const current = await call(customer, mode, '1.4.0');
        expect(current).toMatchObject({
          status: 'ACTIVE',
          update: { ...update13, available: false },
        });
      }
    });

    it('carries the same block in the login envelope', async () => {
      await configure(['1.2.0', '1.4.0'], { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      const customer = await newCustomer();

      const res = await clientLogin(app, { username: customer.username, appVersion: '1.3.0' });

      expect(res.status).toBe(200);
      expect(verified((res.body as ClientLoginResponse).envelope)).toMatchObject({
        status: 'ACTIVE',
        update: {
          required: false,
          available: true,
          latest: '1.4.0',
          min: '1.2.0',
          url: downloadUrlOf('1.4.0'),
          notes: NOTES_140,
        },
      });
    });

    it('keeps the latest number with a null link and notes when its row is gone', async () => {
      await configure(['1.2.0'], { latestVersion: '1.4.0', minSupportedVersion: null });
      const customer = await newCustomer();

      expect((await call(customer, 'check', '1.3.0')).update).toEqual({
        ...NO_UPDATE,
        available: true,
        latest: '1.4.0',
      });
    });
  });

  describe('forced update (TCCN 4)', () => {
    const REQUIRED: LicenseUpdateInfo = {
      required: true,
      available: true,
      latest: '1.4.0',
      min: '1.2.0',
      url: downloadUrlOf('1.4.0'),
      notes: NOTES_140,
    };
    const past = new Date(NOW.getTime() - HOUR);

    it.each<[string, LicenseStatus, number, Partial<CreateCustomerInput>]>([
      ['in term', 'UPDATE_REQUIRED', 200, {}],
      [
        'on trial',
        'UPDATE_REQUIRED',
        200,
        { isTrial: true, expiresAt: new Date(NOW.getTime() + 3 * DAY) },
      ],
      ['expired', 'EXPIRED', 200, { expiresAt: past }],
      ['never activated', 'PENDING_PAYMENT', 200, { expiresAt: null }],
      ['locked', 'LOCKED', 403, { locked: true, lockedReason: 'Nợ tiền', lockedAt: past }],
      ['deleted', 'DELETED', 403, { deletedAt: past }],
    ])(
      'gives a customer %s the status %s on check, heartbeat and login (HTTP %i) with update.required',
      async (_label, status, loginStatus, input) => {
        await configure(['1.2.0', '1.4.0'], {
          latestVersion: '1.4.0',
          minSupportedVersion: '1.2.0',
        });
        const customer = await newCustomer(input);
        const usable = status === 'UPDATE_REQUIRED';

        for (const mode of MODES) {
          expect(await call(customer, mode, '1.1.9')).toMatchObject({
            status,
            offlineValidUntil: null,
            update: REQUIRED,
          });
        }

        const res = await clientLogin(app, { username: customer.username, appVersion: '1.1.9' });
        expect(res.status).toBe(loginStatus);
        let envelope: LicenseEnvelope;
        if (loginStatus === 200) {
          const body = res.body as ClientLoginResponse;
          expect(body.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
          envelope = body.envelope;
        } else {
          const { error } = res.body as ErrorBody;
          expect(error.code).toBe(status);
          expect(Object.keys(error.details)).toEqual(['envelope']);
          envelope = error.details.envelope as LicenseEnvelope;
        }
        expect(verified(envelope)).toMatchObject({
          status,
          offlineValidUntil: null,
          update: REQUIRED,
        });
        if (usable) {
          // Đăng nhập vẫn tạo phiên: phần mềm chỉ hiện màn hình Bắt buộc cập nhật (UX 4.6).
          expect(
            await prisma.clientSession.count({ where: { customerId: customer.id, endedAt: null } }),
          ).toBe(1);
        }
      },
    );

    it('lets the same customer back to ACTIVE / TRIAL once the app reaches the minimum', async () => {
      await configure(['1.2.0', '1.4.0'], { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      const active = await newCustomer();
      const trial = await newCustomer({
        isTrial: true,
        expiresAt: new Date(NOW.getTime() + 3 * DAY),
      });

      expect(await call(active, 'check', '1.2.0')).toMatchObject({
        status: 'ACTIVE',
        update: { ...REQUIRED, required: false },
      });
      expect((await call(trial, 'heartbeat', '1.2.0')).status).toBe('TRIAL');
    });
  });

  describe('semver comparison (TCCN 4)', () => {
    it('treats 1.10.0 as newer than a 1.9.0 minimum', async () => {
      await configure(['1.9.0', '1.10.0'], {
        latestVersion: '1.10.0',
        minSupportedVersion: '1.9.0',
      });
      const customer = await newCustomer();

      expect(await call(customer, 'check', '1.10.0')).toMatchObject({
        status: 'ACTIVE',
        update: { required: false, available: false, latest: '1.10.0', min: '1.9.0' },
      });
      expect(await call(customer, 'check', '1.9.1')).toMatchObject({
        status: 'ACTIVE',
        update: { required: false, available: true },
      });
      expect(await call(customer, 'check', '1.8.10')).toMatchObject({
        status: 'UPDATE_REQUIRED',
        update: { required: true },
      });
    });

    it('treats 1.2.0-beta.1 as older than a 1.2.0 minimum', async () => {
      await configure(['1.2.0', '1.4.0'], { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
      const customer = await newCustomer();

      expect(await call(customer, 'heartbeat', '1.2.0-beta.1')).toMatchObject({
        status: 'UPDATE_REQUIRED',
        update: { required: true, available: true },
      });
    });
  });

  describe('nothing configured (TCCN 5)', () => {
    it.each(['0.0.1', '1.2.0', '99.0.0'])(
      'never changes the status of app %s and has an empty update block',
      async (appVersion) => {
        await setAppSettings(prisma, { latestVersion: null, minSupportedVersion: null });
        const active = await newCustomer();
        const trial = await newCustomer({
          isTrial: true,
          expiresAt: new Date(NOW.getTime() + 3 * DAY),
        });

        for (const mode of MODES) {
          expect(await call(active, mode, appVersion)).toMatchObject({
            status: 'ACTIVE',
            update: NO_UPDATE,
          });
          expect(await call(trial, mode, appVersion)).toMatchObject({
            status: 'TRIAL',
            update: NO_UPDATE,
          });
        }
      },
    );

    it('has an empty update block when the app group was never stored', async () => {
      const customer = await newCustomer();
      expect(await prisma.setting.count({ where: { key: 'app' } })).toBe(0);

      const payload = await call(customer, 'check', '1.0.0');

      expect(payload).toMatchObject({ status: 'ACTIVE', update: NO_UPDATE });
    });
  });

  describe('huge version numbers', () => {
    it.each(MODES)(
      'rejects X-App-Version %s above Number.MAX_SAFE_INTEGER with 400 on the header, not 500',
      async (mode) => {
        await configure(['1.2.0', '1.4.0'], {
          latestVersion: '1.4.0',
          minSupportedVersion: '1.2.0',
        });
        const customer = await newCustomer();
        const opened = await openClientSession(prisma, { customerId: customer.id });
        const ip = nextClientIp();

        const res = await clientLicenseCall(app, mode, { ...opened, appVersion: HUGE_VERSION, ip });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: ERROR_MESSAGES.VALIDATION_ERROR,
            details: { fields: [{ field: 'X-App-Version', message: APP_VERSION_MESSAGE }] },
          },
        });
        const requestId = res.headers['x-request-id'] as string;
        const line = await waitForLine(stream, (l) => l.requestId === requestId && l.level === 40);
        expect(line).toMatchObject({
          event: 'client_request_rejected',
          code: ErrorCode.VALIDATION_ERROR,
          status: 400,
          sessionId: opened.session.id,
          customerId: customer.id,
          ip,
          appVersion: HUGE_VERSION,
        });
        const session = await prisma.clientSession.findUniqueOrThrow({
          where: { id: opened.session.id },
        });
        expect(session.appVersion).toBeNull();
      },
    );

    it('rejects a login appVersion above Number.MAX_SAFE_INTEGER with 400 on appVersion', async () => {
      await configure(['1.2.0'], { latestVersion: '1.2.0', minSupportedVersion: '1.2.0' });
      const customer = await newCustomer();

      const res = await clientLogin(app, { username: customer.username, appVersion: HUGE_VERSION });

      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error).toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        details: { fields: [{ field: 'appVersion', message: APP_VERSION_MESSAGE }] },
      });
      expect(await prisma.clientSession.count({ where: { customerId: customer.id } })).toBe(0);
    });
  });
});
