import { generateKeyPairSync } from 'node:crypto';
import {
  CLIENT_LOGIN_RATE_LIMITED_MESSAGE,
  type ClientLoginInput,
  ERROR_MESSAGES,
  ErrorCode,
  LICENSE_ANNOUNCEMENT_KEYS,
  type LicenseAnnouncement,
  type LicensePayloadV1,
  lockedMessage,
} from '@license-system/shared';
import { hashSessionToken } from '../../common/auth/client-request';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import type { Clock } from '../../common/time/clock';
import type { PrismaService } from '../../prisma/prisma.service';
import { rawPublicKeyBase64 } from '../license/license-key';
import type { AnnouncementsService } from '../announcements/announcements.service';
import type { AppVersionsService } from '../app-versions/app-versions.service';
import type { AppUpdateConfig } from '../license/license-payload';
import { LicenseSigner } from '../license/license-signer';
import type { SettingsService } from '../settings/settings.service';
import { ClientAuthService } from './client-auth.service';
import { ClientLoginAttempts } from './client-login-attempts';

jest.mock('../../common/auth/password', () => ({
  hashPassword: jest.fn(),
  verifyPassword: jest.fn(),
}));

const hashPasswordMock = hashPassword as jest.MockedFunction<typeof hashPassword>;
const verifyPasswordMock = verifyPassword as jest.MockedFunction<typeof verifyPassword>;

/** 2026-12-10 12:00 giờ VN. */
const NOW = new Date('2026-12-10T05:00:00.000Z');
const IP = '203.0.113.9';
/** Request của phần mềm: `clientIp(REQ)` và địa chỉ lưu đều là `IP`. */
const REQ = { ips: [IP], ip: '127.0.0.1' };
const CUSTOMER_ID = '6f1c0000-0000-4000-8000-000000000002';
const DEVICE_ID = 'a3b90000-0000-4000-8000-000000000003';
const SESSION_ID = 'c0de0000-0000-4000-8000-000000000001';
const REAL_HASH = '$argon2id$real';
const DUMMY_HASH = '$argon2id$dummy';
const PASSWORD = 'matkhau123';
const OWNER_ID = '5e0a0000-0000-4000-8000-0000000000a1';
const PLAN_ID = '6f1c0000-0000-4000-8000-0000000000b1';

/** Thông báo mà `AnnouncementsService.activeFor` trả (Story 3.5). */
const ANNOUNCEMENTS: LicenseAnnouncement[] = [
  { id: '9c4f0000-0000-4000-8000-000000000001', title: 'Chào', content: 'A\nB', level: 'INFO' },
  { id: '9c4f0000-0000-4000-8000-000000000002', title: 'Lưu ý', content: 'C', level: 'WARNING' },
];

const INPUT: ClientLoginInput = {
  username: 'khach1',
  password: PASSWORD,
  fingerprint: 'a'.repeat(64),
  deviceName: 'Máy văn phòng',
  os: '',
  appVersion: '1.2.0',
  nonce: 'AAECAwQFBgcICQoLDA0ODw',
};

interface LockedRow {
  id: string;
  code: string;
  passwordHash: string;
  deletedAt: Date | null;
  locked: boolean;
  lockedReason: string | null;
  expiresAt: Date | null;
  isTrial: boolean;
  maxDevices: number;
  mustChangePassword: boolean;
  ownerId: string;
  currentPlanId: string | null;
}

function lockedRow(overrides: Partial<LockedRow> = {}): LockedRow {
  return {
    id: CUSTOMER_ID,
    code: 'KH000123',
    passwordHash: REAL_HASH,
    deletedAt: null,
    locked: false,
    lockedReason: null,
    expiresAt: new Date('2026-12-20T16:59:59.000Z'),
    isTrial: false,
    maxDevices: 1,
    mustChangePassword: false,
    ownerId: OWNER_ID,
    currentPlanId: PLAN_ID,
    ...overrides,
  };
}

interface SetupOptions {
  /** Khách tìm theo username (ngoài transaction); null = username lạ. */
  found?: { id: string; passwordHash: string } | null;
  /** Dòng khách đọc dưới khóa. */
  row?: LockedRow;
  locked?: boolean;
  queryRaw?: () => Promise<unknown>;
  /** Bộ đếm thật thay cho bộ đếm giả (`attempts` trả về vẫn là bộ giả, không dùng tới). */
  realAttempts?: ClientLoginAttempts;
  /** Cấu hình phiên bản mà `AppVersionsService.updateConfig()` trả; mặc định chưa cấu hình. */
  versions?: AppUpdateConfig;
}

function setup({
  found = { id: CUSTOMER_ID, passwordHash: REAL_HASH },
  row = lockedRow(),
  locked = false,
  queryRaw,
  realAttempts,
  versions = { latest: null, min: null },
}: SetupOptions = {}) {
  /** Thứ tự các thao tác DB (để kiểm `LoginEvent` FAILED ghi sau khi transaction kết thúc). */
  const order: string[] = [];
  const record =
    <T>(name: string, value: T) =>
    (...args: unknown[]) => {
      order.push(name);
      void args;
      return Promise.resolve(value);
    };
  const tx = {
    $queryRaw: jest.fn(queryRaw ?? record('tx.$queryRaw', [row])),
    $executeRaw: jest.fn(record('tx.$executeRaw', 1)),
    device: {
      findUnique: jest.fn(record<unknown>('tx.device.findUnique', null)),
      findMany: jest.fn(record('tx.device.findMany', [])),
      create: jest.fn(record('tx.device.create', { id: DEVICE_ID })),
      update: jest.fn(record('tx.device.update', { id: DEVICE_ID })),
    },
    trialDeviceUsage: {
      findUnique: jest.fn(record('tx.trialDeviceUsage.findUnique', null)),
      createMany: jest.fn(record('tx.trialDeviceUsage.createMany', { count: 1 })),
    },
    clientSession: {
      findFirst: jest.fn(record('tx.clientSession.findFirst', null)),
      updateMany: jest.fn(record('tx.clientSession.updateMany', { count: 0 })),
      create: jest.fn(record('tx.clientSession.create', { id: SESSION_ID })),
    },
    customer: { update: jest.fn(record('tx.customer.update', { id: CUSTOMER_ID })) },
    loginEvent: { create: jest.fn(record('tx.loginEvent.create', { id: 1n })) },
  };
  const prisma = {
    customer: { findFirst: jest.fn().mockResolvedValue(found) },
    loginEvent: { create: jest.fn(record('prisma.loginEvent.create', { id: 2n })) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
      order.push('$transaction:start');
      try {
        return await fn(tx);
      } finally {
        order.push('$transaction:end');
      }
    }),
  };
  const settings = {
    get: jest.fn().mockResolvedValue({
      warnDays: 2,
      offlineGraceHours: 24,
      heartbeatIntervalMinutes: 5,
      sessionPolicy: 'KICK_OLD',
    }),
  } as unknown as SettingsService;
  const appVersions = {
    updateConfig: jest.fn().mockResolvedValue(versions),
  } as unknown as AppVersionsService;
  const announcements = {
    activeFor: jest.fn(record('activeFor', ANNOUNCEMENTS)),
  };
  const { privateKey } = generateKeyPairSync('ed25519');
  const signer = new LicenseSigner({
    kid: 'k1',
    privateKey,
    publicKey: rawPublicKeyBase64(privateKey),
  });
  const attempts = {
    isLocked: jest.fn().mockReturnValue(locked),
    registerFailure: jest.fn(),
    clear: jest.fn(),
  };
  const clock: Clock = { now: () => NOW };
  const service = new ClientAuthService(
    prisma as unknown as PrismaService,
    settings,
    appVersions,
    announcements as unknown as AnnouncementsService,
    signer,
    realAttempts ?? (attempts as unknown as ClientLoginAttempts),
    clock,
  );
  service.onModuleInit();
  return { service, prisma, tx, attempts, order, announcements };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }
  throw new Error('login did not throw');
}

/**
 * Lần thử được đếm một lần, trước khi kiểm mật khẩu (không `await` giữa `isLocked` và
 * `registerFailure`); `cleared` thì mật khẩu đúng đã xóa bộ đếm sau đó.
 */
function expectCounted(
  attempts: { registerFailure: jest.Mock; clear: jest.Mock },
  { cleared }: { cleared: boolean },
): void {
  expect(attempts.registerFailure).toHaveBeenCalledTimes(1);
  expect(attempts.registerFailure).toHaveBeenCalledWith('khach1', IP);
  expect(attempts.registerFailure.mock.invocationCallOrder[0]).toBeLessThan(
    verifyPasswordMock.mock.invocationCallOrder[0]!,
  );
  if (cleared) {
    expect(attempts.clear).toHaveBeenCalledTimes(1);
    expect(attempts.clear).toHaveBeenCalledWith('khach1', IP);
    expect(verifyPasswordMock.mock.invocationCallOrder[0]).toBeLessThan(
      attempts.clear.mock.invocationCallOrder[0]!,
    );
  } else {
    expect(attempts.clear).not.toHaveBeenCalled();
  }
}

function decode(envelope: { license: string }): LicensePayloadV1 {
  return JSON.parse(
    Buffer.from(envelope.license, 'base64url').toString('utf8'),
  ) as LicensePayloadV1;
}

const EVENT_FIELDS = {
  usernameAttempted: 'khach1',
  ip: IP,
  deviceName: 'Máy văn phòng',
  fingerprintHash: 'a'.repeat(64),
  os: null,
  appVersion: '1.2.0',
  createdAt: NOW,
};

beforeEach(() => {
  hashPasswordMock.mockReset().mockResolvedValue(DUMMY_HASH);
  verifyPasswordMock
    .mockReset()
    .mockImplementation((hash, plain) => Promise.resolve(hash === REAL_HASH && plain === PASSWORD));
});

describe('ClientAuthService.login', () => {
  it('answers 429 RATE_LIMITED while locked, without checking the password or counting', async () => {
    const { service, prisma, attempts, order } = setup({ locked: true });

    const err = await errorOf(service.login(INPUT, REQ));

    expect(err.getStatus()).toBe(429);
    expect(err.code).toBe(ErrorCode.RATE_LIMITED);
    expect(err.message).toBe(CLIENT_LOGIN_RATE_LIMITED_MESSAGE);
    expect(err.details).toEqual({});
    expect(attempts.isLocked).toHaveBeenCalledWith('khach1', IP);
    expect(verifyPasswordMock).not.toHaveBeenCalled();
    expect(attempts.registerFailure).not.toHaveBeenCalled();
    expect(attempts.clear).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(order).toEqual(['prisma.loginEvent.create']);
    expect(prisma.loginEvent.create).toHaveBeenCalledWith({
      data: {
        ...EVENT_FIELDS,
        customerId: CUSTOMER_ID,
        result: 'FAILED',
        reason: ErrorCode.RATE_LIMITED,
      },
      select: { id: true },
    });
  });

  it('checks an unknown username against the dummy hash, counts it and records no customer', async () => {
    const { service, prisma, attempts } = setup({ found: null });

    const err = await errorOf(service.login(INPUT, REQ));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.INVALID_CREDENTIALS);
    expect(err.message).toBe(ERROR_MESSAGES.INVALID_CREDENTIALS);
    expect(verifyPasswordMock).toHaveBeenCalledWith(DUMMY_HASH, PASSWORD);
    expectCounted(attempts, { cleared: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.loginEvent.create).toHaveBeenCalledWith({
      data: {
        ...EVENT_FIELDS,
        customerId: null,
        result: 'FAILED',
        reason: ErrorCode.INVALID_CREDENTIALS,
      },
      select: { id: true },
    });
  });

  it('counts a wrong password and records the customer', async () => {
    const { service, prisma, attempts } = setup();

    const err = await errorOf(service.login({ ...INPUT, password: 'sai' }, REQ));

    expect(err.code).toBe(ErrorCode.INVALID_CREDENTIALS);
    expect(verifyPasswordMock).toHaveBeenCalledWith(REAL_HASH, 'sai');
    expectCounted(attempts, { cleared: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.loginEvent.create.mock.calls[0][0]).toMatchObject({
      data: { customerId: CUSTOMER_ID, result: 'FAILED', reason: ErrorCode.INVALID_CREDENTIALS },
    });
  });

  it('clears the counter on a right password, then records the rejection after the rollback', async () => {
    const { service, prisma, tx, attempts, order } = setup({
      row: lockedRow({ locked: true, lockedReason: 'Nợ tiền' }),
    });

    const err = await errorOf(service.login(INPUT, REQ));

    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe(ErrorCode.LOCKED);
    expect(err.message).toBe(lockedMessage('Nợ tiền'));
    expect(Object.keys(err.details)).toEqual(['envelope']);
    expect(decode(err.details.envelope as { license: string })).toMatchObject({
      status: 'LOCKED',
      reason: 'Nợ tiền',
      sessionId: null,
      deviceId: null,
      offlineValidUntil: null,
      fingerprint: INPUT.fingerprint,
      nonce: INPUT.nonce,
    });
    expectCounted(attempts, { cleared: true });
    // FAILED ghi qua `prisma` sau khi transaction kết thúc, không qua `tx`.
    expect(order).toEqual([
      '$transaction:start',
      'tx.$queryRaw',
      'activeFor',
      '$transaction:end',
      'prisma.loginEvent.create',
    ]);
    expect(tx.loginEvent.create).not.toHaveBeenCalled();
    expect(prisma.loginEvent.create.mock.calls[0][0]).toMatchObject({
      data: { customerId: CUSTOMER_ID, result: 'FAILED', reason: ErrorCode.LOCKED },
    });
  });

  it('locks the customer row FOR UPDATE by id inside the transaction', async () => {
    const { service, tx } = setup();

    await service.login(INPUT, REQ);

    const [strings, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(strings.join('?').replace(/\s+/g, ' ').trim()).toMatch(
      /FROM "Customer" WHERE "id" = \?::uuid FOR UPDATE$/,
    );
    expect(values).toEqual([CUSTOMER_ID]);
  });

  it('rejects with INVALID_CREDENTIALS when the password changed before the lock', async () => {
    const { service, prisma, tx, attempts, announcements } = setup({
      row: lockedRow({ passwordHash: '$argon2id$new' }),
    });

    const err = await errorOf(service.login(INPUT, REQ));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.INVALID_CREDENTIALS);
    // Mật khẩu đã đúng lúc kiểm: lần thử được xóa khỏi bộ đếm, không tính là sai.
    expectCounted(attempts, { cleared: true });
    expect(tx.clientSession.create).not.toHaveBeenCalled();
    expect(announcements.activeFor).not.toHaveBeenCalled();
    expect(prisma.loginEvent.create.mock.calls[0][0]).toMatchObject({
      data: { result: 'FAILED', reason: ErrorCode.INVALID_CREDENTIALS },
    });
  });

  it('records nothing for an error that is not an AppException', async () => {
    const failure = new Error('connection lost');
    const { service, prisma, attempts } = setup({ queryRaw: () => Promise.reject(failure) });

    await expect(service.login(INPUT, REQ)).rejects.toBe(failure);

    expect(attempts.clear).toHaveBeenCalled();
    expect(prisma.loginEvent.create).not.toHaveBeenCalled();
  });

  it('logs in: new device, session with the token hash only, SUCCESS event in the transaction', async () => {
    const { service, prisma, tx, attempts } = setup();

    const res = await service.login({ ...INPUT, os: 'macOS 15.1' }, REQ);

    expect(Object.keys(res)).toEqual(['sessionToken', 'mustChangePassword', 'envelope']);
    expect(res.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.mustChangePassword).toBe(false);
    expect(decode(res.envelope)).toMatchObject({
      status: 'ACTIVE',
      customerId: CUSTOMER_ID,
      deviceId: DEVICE_ID,
      sessionId: SESSION_ID,
      fingerprint: INPUT.fingerprint,
      nonce: INPUT.nonce,
      serverTime: NOW.toISOString(),
    });
    expectCounted(attempts, { cleared: true });
    expect(tx.device.create.mock.calls[0][0]).toMatchObject({
      data: {
        customerId: CUSTOMER_ID,
        fingerprintHash: INPUT.fingerprint,
        name: 'Máy văn phòng',
        os: 'macOS 15.1',
        appVersion: '1.2.0',
        firstSeenAt: NOW,
        lastSeenAt: NOW,
      },
    });
    expect(tx.clientSession.updateMany.mock.calls[0][0]).toEqual({
      where: { customerId: CUSTOMER_ID, endedAt: null },
      data: { endedAt: NOW, endReason: 'KICKED_BY_NEW_LOGIN' },
    });
    expect(tx.clientSession.create.mock.calls[0][0]).toMatchObject({
      data: {
        customerId: CUSTOMER_ID,
        deviceId: DEVICE_ID,
        tokenHash: hashSessionToken(res.sessionToken),
        startedAt: NOW,
        lastHeartbeatAt: NOW,
        ip: IP,
        appVersion: '1.2.0',
      },
    });
    expect(tx.customer.update.mock.calls[0][0]).toMatchObject({ data: { lastLoginAt: NOW } });
    expect(tx.trialDeviceUsage.createMany).not.toHaveBeenCalled();
    expect(tx.loginEvent.create.mock.calls[0][0]).toEqual({
      data: {
        ...EVENT_FIELDS,
        os: 'macOS 15.1',
        customerId: CUSTOMER_ID,
        result: 'SUCCESS',
        reason: null,
      },
      select: { id: true },
    });
    expect(prisma.loginEvent.create).not.toHaveBeenCalled();
    // Token thô không đi vào DB (chỉ sha256 của nó ở `tokenHash`).
    const written = JSON.stringify(
      Object.values(tx).flatMap((model) =>
        typeof model === 'function'
          ? (model as jest.Mock).mock.calls
          : Object.values(model).flatMap((fn) => (fn as jest.Mock).mock.calls),
      ),
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    expect(written).not.toContain(res.sessionToken);
  });

  it('reuses a device in use without counting slots, and returns mustChangePassword', async () => {
    const { service, tx } = setup({ row: lockedRow({ mustChangePassword: true }) });
    tx.device.findUnique.mockResolvedValue({ id: DEVICE_ID, revokedAt: null });

    const res = await service.login(INPUT, REQ);

    expect(res.mustChangePassword).toBe(true);
    expect(tx.device.findMany).not.toHaveBeenCalled();
    expect(tx.device.create).not.toHaveBeenCalled();
    expect(tx.device.update.mock.calls[0][0]).toEqual({
      where: { id: DEVICE_ID },
      data: {
        name: 'Máy văn phòng',
        os: null,
        appVersion: '1.2.0',
        lastSeenAt: NOW,
        revokedAt: null,
        revokedById: null,
      },
      select: { id: true },
    });
  });

  it('counts each attempt before Argon2: a 6th concurrent wrong attempt gets 429 while 5 are pending', async () => {
    const attempts = new ClientLoginAttempts({ now: () => NOW });
    const { service, prisma } = setup({ realAttempts: attempts });
    let release!: (ok: boolean) => void;
    const pending = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    verifyPasswordMock.mockImplementation(() => pending);
    const wrong = { ...INPUT, password: 'sai' };

    const firstFive = Array.from({ length: 5 }, () => service.login(wrong, REQ));
    for (let i = 0; i < 100 && verifyPasswordMock.mock.calls.length < 5; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(verifyPasswordMock).toHaveBeenCalledTimes(5);

    const sixth = await errorOf(service.login(wrong, REQ));

    expect(sixth.getStatus()).toBe(429);
    expect(sixth.code).toBe(ErrorCode.RATE_LIMITED);
    expect(sixth.message).toBe(CLIENT_LOGIN_RATE_LIMITED_MESSAGE);
    expect(verifyPasswordMock).toHaveBeenCalledTimes(5);

    release(false);
    for (const result of await Promise.allSettled(firstFive)) {
      expect(result.status).toBe('rejected');
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        code: ErrorCode.INVALID_CREDENTIALS,
      });
    }
    expect(attempts.isLocked('khach1', IP)).toBe(true);
    expect(prisma.loginEvent.create).toHaveBeenCalledTimes(6);
  });

  it('keys the counter by the IPv6 /64 subnet and stores the bare IPv6 address', async () => {
    const ipv6 = { ips: ['2001:db8:1:2:aaaa:bbbb:cccc:dddd'], ip: '::1' };
    const subnet = '2001:db8:1:2::/64';
    const address = '2001:db8:1:2:aaaa:bbbb:cccc:dddd';

    const ok = setup();
    await ok.service.login(INPUT, ipv6);

    expect(ok.attempts.isLocked).toHaveBeenCalledWith('khach1', subnet);
    expect(ok.attempts.registerFailure).toHaveBeenCalledWith('khach1', subnet);
    expect(ok.attempts.clear).toHaveBeenCalledWith('khach1', subnet);
    expect(ok.tx.clientSession.create.mock.calls[0][0]).toMatchObject({ data: { ip: address } });
    expect(ok.tx.loginEvent.create.mock.calls[0][0]).toMatchObject({ data: { ip: address } });

    const failed = setup();
    await errorOf(failed.service.login({ ...INPUT, password: 'sai' }, ipv6));

    expect(failed.attempts.registerFailure).toHaveBeenCalledWith('khach1', subnet);
    expect(failed.prisma.loginEvent.create.mock.calls[0][0]).toMatchObject({
      data: { ip: address, result: 'FAILED' },
    });
  });
});

describe('ClientAuthService.login update block (Story 3.4)', () => {
  /** latest `1.4.0`, min `1.2.0`; `INPUT.appVersion` là `1.2.0`. */
  const VERSIONS: AppUpdateConfig = {
    latest: {
      version: '1.4.0',
      downloadUrl: 'https://example.com/app-1.4.0.dmg',
      releaseNotes: 'Sửa lỗi xuất video.',
    },
    min: '1.2.0',
  };
  const UPDATE_FOR_119 = {
    required: true,
    available: true,
    latest: '1.4.0',
    min: '1.2.0',
    url: 'https://example.com/app-1.4.0.dmg',
    notes: 'Sửa lỗi xuất video.',
  };

  it('logs in with UPDATE_REQUIRED when the body appVersion is older than the minimum', async () => {
    const { service, tx } = setup({ versions: VERSIONS });

    const res = await service.login({ ...INPUT, appVersion: '1.1.9' }, REQ);

    expect(decode(res.envelope)).toMatchObject({
      status: 'UPDATE_REQUIRED',
      sessionId: SESSION_ID,
      offlineValidUntil: null,
      update: UPDATE_FOR_119,
    });
    // Đăng nhập vẫn thành công: phiên được tạo, app chỉ hiện màn hình cập nhật.
    expect(tx.clientSession.create).toHaveBeenCalledTimes(1);
  });

  it('keeps ACTIVE with an available update when the app meets the minimum', async () => {
    const { service } = setup({ versions: VERSIONS });

    const res = await service.login(INPUT, REQ);

    expect(decode(res.envelope)).toMatchObject({
      status: 'ACTIVE',
      update: { ...UPDATE_FOR_119, required: false },
    });
  });

  it('carries the update block in the envelope of a 403 rejection', async () => {
    const { service } = setup({
      versions: VERSIONS,
      row: lockedRow({ locked: true, lockedReason: 'Nợ tiền' }),
    });

    const err = await errorOf(service.login({ ...INPUT, appVersion: '1.1.9' }, REQ));

    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe(ErrorCode.LOCKED);
    expect(decode(err.details.envelope as { license: string })).toMatchObject({
      status: 'LOCKED',
      reason: 'Nợ tiền',
      update: UPDATE_FOR_119,
    });
  });
});

describe('ClientAuthService.login announcements (Story 3.5)', () => {
  it('reads the active announcements in the transaction for the locked owner and plan, at now', async () => {
    const { service, tx, announcements, order } = setup();

    const res = await service.login(INPUT, REQ);

    expect(announcements.activeFor).toHaveBeenCalledTimes(1);
    expect(announcements.activeFor).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, currentPlanId: PLAN_ID }),
      NOW,
      tx,
    );
    // Ngay sau khi khóa dòng khách và đọc `now`, trước mọi bước khác của transaction.
    expect(order.slice(0, 3)).toEqual(['$transaction:start', 'tx.$queryRaw', 'activeFor']);
    const [strings] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray];
    expect(strings.join('?').replace(/\s+/g, ' ')).toContain(
      '"maxDevices", "mustChangePassword", "ownerId", "currentPlanId" FROM "Customer"',
    );
    const payload = decode(res.envelope);
    expect(payload.announcements).toEqual(ANNOUNCEMENTS);
    for (const item of payload.announcements) {
      expect(Object.keys(item)).toEqual([...LICENSE_ANNOUNCEMENT_KEYS]);
    }
  });

  it('passes a null plan for a customer without a plan', async () => {
    const { service, announcements } = setup({ row: lockedRow({ currentPlanId: null }) });

    await service.login(INPUT, REQ);

    expect(announcements.activeFor.mock.calls[0]![0]).toMatchObject({
      ownerId: OWNER_ID,
      currentPlanId: null,
    });
  });

  it.each([
    ['LOCKED', lockedRow({ locked: true, lockedReason: 'Nợ tiền' })],
    ['DELETED', lockedRow({ deletedAt: new Date('2026-12-01T00:00:00.000Z') })],
  ])('carries the same announcements in the envelope of a 403 %s', async (code, row) => {
    const { service, announcements } = setup({ row });

    const err = await errorOf(service.login(INPUT, REQ));

    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe(code);
    expect(announcements.activeFor).toHaveBeenCalledTimes(1);
    expect(decode(err.details.envelope as { license: string }).announcements).toEqual(
      ANNOUNCEMENTS,
    );
  });
});
