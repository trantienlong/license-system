import { generateKeyPairSync } from 'node:crypto';
import { ErrorCode } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import type {
  ClientRejectionRequest,
  ClientSessionContext,
} from '../../common/auth/client-request';
import { AppException } from '../../common/errors/app.exception';
import type { Clock } from '../../common/time/clock';
import type { SessionEndReason } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AppVersionsService } from '../app-versions/app-versions.service';
import type { SettingsService } from '../settings/settings.service';
import { rawPublicKeyBase64 } from './license-key';
import type { AppUpdateConfig, LicenseCustomer } from './license-payload';
import { LicenseSigner } from './license-signer';
import { LicenseService } from './license.service';

const MINUTE = 60_000;
/** 2026-12-10 12:00 giờ VN. */
const NOW = new Date('2026-12-10T05:00:00.000Z');

const CTX: ClientSessionContext = {
  sessionId: 'c0de0000-0000-4000-8000-000000000001',
  customerId: '6f1c0000-0000-4000-8000-000000000002',
  deviceId: 'a3b90000-0000-4000-8000-000000000003',
  fingerprint: 'a'.repeat(64),
  appVersion: '1.3.0',
  ip: '203.0.113.5',
};
const NONCE = 'AAECAwQFBgcICQoLDA0ODw';
const REQ = {
  method: 'POST',
  path: '/api/client/license/heartbeat',
  headers: { 'x-device-fingerprint': CTX.fingerprint, 'x-app-version': CTX.appVersion },
  ips: [CTX.ip],
  ip: '127.0.0.1',
} as unknown as ClientRejectionRequest;

const CUSTOMER: LicenseCustomer = {
  id: CTX.customerId,
  code: 'KH000123',
  deletedAt: null,
  locked: false,
  lockedReason: null,
  expiresAt: new Date('2026-12-20T16:59:59.000Z'),
  isTrial: false,
};

interface SessionRow {
  lastHeartbeatAt: Date;
  endedAt: Date | null;
  endReason: SessionEndReason | null;
}

type Command = { kind: string; sql?: string; values?: unknown[]; args?: unknown };

/** Chưa cấu hình phiên bản (mặc định của Story 1.9). */
const NO_VERSIONS: AppUpdateConfig = { latest: null, min: null };

/**
 * Transaction giả: ghi lại mọi lệnh theo thứ tự, trả dòng khách / phiên cho hai lệnh khóa.
 * `versions` là cấu hình phiên bản mà `AppVersionsService.updateConfig()` trả.
 */
function setup(
  session: SessionRow | null,
  customer: LicenseCustomer | null = CUSTOMER,
  versions: AppUpdateConfig = NO_VERSIONS,
) {
  const commands: Command[] = [];
  const sqlOf = (strings: TemplateStringsArray) => strings.join('?').replace(/\s+/g, ' ').trim();
  const tx = {
    $queryRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = sqlOf(strings);
      commands.push({ kind: '$queryRaw', sql, values });
      if (sql.includes('FROM "Customer"')) return Promise.resolve(customer ? [customer] : []);
      if (sql.includes('FROM "ClientSession"')) return Promise.resolve(session ? [session] : []);
      throw new Error(`unexpected query ${sql}`);
    }),
    $executeRaw: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
      commands.push({ kind: '$executeRaw', sql: sqlOf(strings), values });
      return Promise.resolve(1);
    }),
    clientSession: {
      update: jest.fn((args: unknown) => {
        commands.push({ kind: 'clientSession.update', args });
        return Promise.resolve({ id: CTX.sessionId });
      }),
    },
    device: {
      update: jest.fn((args: unknown) => {
        commands.push({ kind: 'device.update', args });
        return Promise.resolve({ id: CTX.deviceId });
      }),
    },
    customer: {
      update: jest.fn((args: unknown) => {
        commands.push({ kind: 'customer.update', args });
        return Promise.resolve({ id: CTX.customerId });
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaService;
  const settings = {
    get: jest.fn().mockResolvedValue({
      warnDays: 2,
      offlineGraceHours: 24,
      heartbeatIntervalMinutes: 5,
    }),
  } as unknown as SettingsService;
  const appVersions = {
    updateConfig: jest.fn().mockResolvedValue(versions),
  } as unknown as AppVersionsService;
  const { privateKey } = generateKeyPairSync('ed25519');
  const signer = new LicenseSigner({
    kid: 'k1',
    privateKey,
    publicKey: rawPublicKeyBase64(privateKey),
  });
  const clock: Clock = { now: () => NOW };
  const warn = jest.fn();
  const logger = { setContext: jest.fn(), warn } as unknown as PinoLogger;
  const service = new LicenseService(prisma, settings, appVersions, signer, clock, logger);
  return { service, commands, warn, signer, appVersions };
}

function open(minutesAgo: number): SessionRow {
  return {
    lastHeartbeatAt: new Date(NOW.getTime() - minutesAgo * MINUTE),
    endedAt: null,
    endReason: null,
  };
}

function decode(envelope: { license: string }): Record<string, unknown> {
  return JSON.parse(Buffer.from(envelope.license, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}

describe('LicenseService', () => {
  it('locks the customer row before the session row, both FOR UPDATE', async () => {
    const { service, commands } = setup(open(5));

    await service.heartbeat(CTX, NONCE, REQ);

    const locks = commands.filter((c) => c.kind === '$queryRaw');
    expect(locks).toHaveLength(2);
    expect(commands[0]).toMatchObject({ kind: '$queryRaw', values: [CTX.customerId] });
    expect(commands[0].sql).toMatch(/FROM "Customer" WHERE "id" = \?::uuid FOR UPDATE$/);
    expect(commands[1]).toMatchObject({ kind: '$queryRaw', values: [CTX.sessionId] });
    expect(commands[1].sql).toMatch(/FROM "ClientSession" WHERE "id" = \?::uuid FOR UPDATE$/);
  });

  it('heartbeat adds the minutes to UsageDaily of the VN day, then touches session, device, customer', async () => {
    const { service, commands } = setup(open(5));

    await service.heartbeat(CTX, NONCE, REQ);

    expect(commands.map((c) => c.kind)).toEqual([
      '$queryRaw',
      '$queryRaw',
      '$executeRaw',
      'clientSession.update',
      'device.update',
      'customer.update',
    ]);
    const upsert = commands[2];
    expect(upsert.sql).toContain('INSERT INTO "UsageDaily"');
    expect(upsert.sql).toContain(
      'ON CONFLICT ("customerId", "date") DO UPDATE SET "minutes" = "UsageDaily"."minutes" + EXCLUDED."minutes"',
    );
    expect(upsert.values).toEqual([CTX.customerId, '2026-12-10', 5]);
    expect(commands[3].args).toEqual({
      where: { id: CTX.sessionId },
      data: { lastHeartbeatAt: NOW, appVersion: '1.3.0' },
      select: { id: true },
    });
    expect(commands[4].args).toEqual({
      where: { id: CTX.deviceId },
      data: { lastSeenAt: NOW, appVersion: '1.3.0' },
      select: { id: true },
    });
    expect(commands[5].args).toEqual({
      where: { id: CTX.customerId },
      data: { lastSeenAt: NOW },
      select: { id: true },
    });
  });

  it('heartbeat caps the minutes at 2 × interval', async () => {
    const { service, commands } = setup(open(180));

    await service.heartbeat(CTX, NONCE, REQ);

    expect(commands.find((c) => c.kind === '$executeRaw')?.values).toEqual([
      CTX.customerId,
      '2026-12-10',
      10,
    ]);
  });

  it('heartbeat with 0 minutes does not upsert UsageDaily', async () => {
    const { service, commands } = setup(open(0));

    await service.heartbeat(CTX, NONCE, REQ);

    expect(commands.some((c) => c.kind === '$executeRaw')).toBe(false);
    expect(commands.map((c) => c.kind)).toContain('clientSession.update');
  });

  it('check never upserts UsageDaily but still sets lastHeartbeatAt = now', async () => {
    const { service, commands } = setup(open(2 * 24 * 60));

    await service.check(CTX, NONCE, REQ);

    expect(commands.map((c) => c.kind)).toEqual([
      '$queryRaw',
      '$queryRaw',
      'clientSession.update',
      'device.update',
      'customer.update',
    ]);
    expect(commands[2].args).toMatchObject({ data: { lastHeartbeatAt: NOW } });
  });

  it('returns a signed envelope built from the locked customer row', async () => {
    const { service, signer } = setup(open(5), { ...CUSTOMER, locked: true, lockedReason: 'Nợ' });

    const { envelope } = await service.check(CTX, NONCE, REQ);

    expect(Object.keys(envelope)).toEqual(['kid', 'license', 'sig']);
    expect(envelope).toEqual(signer.sign(decode(envelope) as { v: number }));
    expect(decode(envelope)).toMatchObject({
      v: 1,
      status: 'LOCKED',
      reason: 'Nợ',
      customerId: CTX.customerId,
      customerCode: 'KH000123',
      deviceId: CTX.deviceId,
      fingerprint: CTX.fingerprint,
      sessionId: CTX.sessionId,
      serverTime: NOW.toISOString(),
      nonce: NONCE,
      heartbeatSec: 300,
    });
  });

  it('carries no update and keeps ACTIVE when no version is configured', async () => {
    const { service } = setup(open(5));

    const { envelope } = await service.check(CTX, NONCE, REQ);

    expect(decode(envelope)).toMatchObject({
      status: 'ACTIVE',
      update: {
        required: false,
        available: false,
        latest: null,
        min: null,
        url: null,
        notes: null,
      },
    });
  });

  it('gives UPDATE_REQUIRED when X-App-Version is older than the minimum, read once per request', async () => {
    const versions: AppUpdateConfig = {
      latest: {
        version: '1.5.0',
        downloadUrl: 'https://example.com/1.5.0.dmg',
        releaseNotes: 'Mới',
      },
      min: '1.4.0',
    };
    const { service, appVersions } = setup(open(5), CUSTOMER, versions);

    for (const mode of ['check', 'heartbeat'] as const) {
      const { envelope } = await service[mode](CTX, NONCE, REQ);
      const payload = decode(envelope);
      expect(payload).toMatchObject({ status: 'UPDATE_REQUIRED', offlineValidUntil: null });
      expect(payload.update).toEqual({
        required: true,
        available: true,
        latest: '1.5.0',
        min: '1.4.0',
        url: 'https://example.com/1.5.0.dmg',
        notes: 'Mới',
      });
    }
    expect(appVersions.updateConfig).toHaveBeenCalledTimes(2);
  });

  it('keeps ACTIVE with only an available update when X-App-Version meets the minimum', async () => {
    const versions: AppUpdateConfig = {
      latest: {
        version: '1.10.0',
        downloadUrl: 'https://example.com/1.10.0.dmg',
        releaseNotes: null,
      },
      min: '1.3.0',
    };
    const { service } = setup(open(5), CUSTOMER, versions);

    const { envelope } = await service.check(CTX, NONCE, REQ);

    expect(decode(envelope)).toMatchObject({
      status: 'ACTIVE',
      update: { required: false, available: true, latest: '1.10.0', min: '1.3.0' },
    });
  });

  it.each<[SessionEndReason, ErrorCode]>([
    ['PASSWORD_RESET', ErrorCode.PASSWORD_RESET],
    ['DEVICE_REVOKED', ErrorCode.DEVICE_REVOKED],
    ['KICKED_BY_NEW_LOGIN', ErrorCode.SESSION_REVOKED],
  ])(
    'answers 401 when the session was ended by %s before the lock, without writing',
    async (endReason, code) => {
      const { service, commands, warn } = setup({ ...open(5), endedAt: NOW, endReason });

      let error: unknown;
      try {
        await service.heartbeat(CTX, NONCE, REQ);
      } catch (err) {
        error = err;
      }

      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(401);
      expect((error as AppException).code).toBe(code);
      expect(commands.map((c) => c.kind)).toEqual(['$queryRaw', '$queryRaw']);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatchObject({
        event: 'client_request_rejected',
        code,
        status: 401,
        sessionId: CTX.sessionId,
        customerId: CTX.customerId,
        ip: CTX.ip,
        fingerprint: CTX.fingerprint,
        appVersion: CTX.appVersion,
      });
    },
  );
});
