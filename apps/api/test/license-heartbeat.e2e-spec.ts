import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  ERROR_MESSAGES,
  ErrorCode,
  type LicenseCheckResponse,
  type LicensePayloadV1,
} from '@license-system/shared';
import type request from 'supertest';
import { vnDate } from '../src/common/time/vnTime';
import type { Customer } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { CaptureStream, waitForLine } from './support/capture-stream';
import {
  type OpenClientSessionInput,
  type OpenedClientSession,
  clientLicenseCall,
  nextClientIp,
  openClientSession,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { createAdminUser } from './support/admin-users';
import { FakeClock } from './support/fake-clock';
import { decodeLicense } from './support/license-envelope';
import { createCustomer } from './support/sales-data';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 2026-12-10 12:00 giờ VN. */
const START = new Date('2026-12-10T05:00:00.000Z');

describe('Client license heartbeat (e2e)', () => {
  const clock = new FakeClock(START);
  const stream = new CaptureStream();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let ownerId: string;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này đọc dòng warn của lần bị chặn (429).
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
    ownerId = (await createAdminUser(prisma, { username: 'heartbeat.owner' })).id;
    await setLicenseSettings(prisma, { heartbeatIntervalMinutes: 5 });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Tua đồng hồ của app tới đúng `at`. */
  function setClock(at: Date): void {
    clock.advance(at.getTime() - clock.now().getTime());
  }

  async function newCustomer(): Promise<Customer> {
    return createCustomer(prisma, {
      ownerId,
      expiresAt: new Date(clock.now().getTime() + 30 * DAY),
    });
  }

  async function customerWithSession(
    input: Omit<OpenClientSessionInput, 'customerId'> = {},
  ): Promise<{ customer: Customer; opened: OpenedClientSession }> {
    const customer = await newCustomer();
    const opened = await openClientSession(prisma, { customerId: customer.id, ...input });
    return { customer, opened };
  }

  /** Các dòng `UsageDaily` của khách: `[ngày giờ VN, phút]`, theo ngày. */
  async function usage(customer: Pick<Customer, 'id'>): Promise<[string, number][]> {
    const rows = await prisma.usageDaily.findMany({
      where: { customerId: customer.id },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => [row.date.toISOString().slice(0, 10), row.minutes]);
  }

  async function ok(call: request.Test): Promise<LicensePayloadV1> {
    const res = await call.expect(200);
    return decodeLicense<LicensePayloadV1>((res.body as LicenseCheckResponse).envelope);
  }

  describe('usage minutes (TCCN 7)', () => {
    it('adds the elapsed minutes, capped at 2 × interval, and touches session, device and customer', async () => {
      const now = clock.now();
      const five = await customerWithSession({
        lastHeartbeatAt: new Date(now.getTime() - 5 * MINUTE),
      });
      const threeHours = await customerWithSession({
        lastHeartbeatAt: new Date(now.getTime() - 3 * HOUR),
      });

      const payload = await ok(
        clientLicenseCall(app, 'heartbeat', { ...five.opened, appVersion: '1.3.0' }),
      );
      await ok(clientLicenseCall(app, 'heartbeat', { ...threeHours.opened, appVersion: '1.3.0' }));

      expect(payload).toMatchObject({ status: 'ACTIVE', serverTime: now.toISOString() });
      expect(await usage(five.customer)).toEqual([['2026-12-10', 5]]);
      expect(await usage(threeHours.customer)).toEqual([['2026-12-10', 10]]);

      for (const { customer, opened } of [five, threeHours]) {
        const session = await prisma.clientSession.findUniqueOrThrow({
          where: { id: opened.session.id },
        });
        const device = await prisma.device.findUniqueOrThrow({ where: { id: opened.device.id } });
        const row = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
        expect(session).toMatchObject({ lastHeartbeatAt: now, appVersion: '1.3.0', endedAt: null });
        expect(device).toMatchObject({ lastSeenAt: now, appVersion: '1.3.0' });
        expect(row.lastSeenAt).toEqual(now);
      }
    });

    it('counts a heartbeat at 00:03 VN into the new VN day only', async () => {
      // 00:03 ngày 11/12 giờ VN = 17:03 UTC ngày 10/12; heartbeat trước lúc 23:58 ngày 10/12 giờ VN.
      setClock(new Date('2026-12-10T17:03:00.000Z'));
      const { customer, opened } = await customerWithSession({
        lastHeartbeatAt: new Date('2026-12-10T16:58:00.000Z'),
      });

      await ok(clientLicenseCall(app, 'heartbeat', opened));

      expect(await usage(customer)).toEqual([['2026-12-11', 5]]);
    });
  });

  describe('check does not count usage (TCCN 8)', () => {
    it('resets lastHeartbeatAt without adding minutes, so the next heartbeat adds only 5', async () => {
      const { customer, opened } = await customerWithSession({
        lastHeartbeatAt: new Date(clock.now().getTime() - 2 * DAY),
      });

      const checkedAt = clock.now();
      await ok(clientLicenseCall(app, 'check', opened));

      expect(await usage(customer)).toEqual([]);
      const session = await prisma.clientSession.findUniqueOrThrow({
        where: { id: opened.session.id },
      });
      expect(session.lastHeartbeatAt).toEqual(checkedAt);

      clock.advance(5 * MINUTE);
      const heartbeatAt = clock.now();
      await ok(clientLicenseCall(app, 'heartbeat', opened));

      expect(await usage(customer)).toEqual([[vnDate(heartbeatAt), 5]]);
    });
  });

  describe('concurrent heartbeats of one session', () => {
    it('adds the capped delta once for 20 parallel heartbeats', async () => {
      const { customer, opened } = await customerWithSession({
        lastHeartbeatAt: new Date(clock.now().getTime() - 3 * HOUR),
      });

      const responses = await Promise.all(
        Array.from({ length: 20 }, () => clientLicenseCall(app, 'heartbeat', opened)),
      );

      expect(responses.map((res) => res.status)).toEqual(Array(20).fill(200));
      const rows = await usage(customer);
      expect(rows.reduce((sum, [, minutes]) => sum + minutes, 0)).toBe(10);
    });
  });

  describe('rate limit (TCCN 9)', () => {
    it('answers the 31st call of a session in a minute with 429, not affecting another session', async () => {
      const p = await customerWithSession();
      const q = await customerWithSession();

      for (let i = 0; i < 30; i++) {
        await ok(clientLicenseCall(app, i % 2 === 0 ? 'check' : 'heartbeat', p.opened));
      }
      const ip = nextClientIp();
      const blocked = await clientLicenseCall(app, 'heartbeat', { ...p.opened, ip });
      const other = await clientLicenseCall(app, 'check', q.opened);

      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        error: {
          code: ErrorCode.RATE_LIMITED,
          message: ERROR_MESSAGES.RATE_LIMITED,
          details: {},
        },
      });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
      expect(other.status).toBe(200);
      const line = await waitForLine(
        stream,
        (l) => l.requestId === blocked.headers['x-request-id'] && l.level === 40,
      );
      expect(line).toMatchObject({
        event: 'client_request_rejected',
        code: ErrorCode.RATE_LIMITED,
        status: 429,
        sessionId: p.opened.session.id,
        customerId: p.customer.id,
        ip,
        fingerprint: p.opened.fingerprint,
      });

      // Lần bị chặn không tính: còn bị chặn tới khi các lần đầu rời cửa sổ 60 s.
      expect((await clientLicenseCall(app, 'check', p.opened)).status).toBe(429);
      clock.advance(61_000);
      await ok(clientLicenseCall(app, 'check', p.opened));
    });
  });
});
