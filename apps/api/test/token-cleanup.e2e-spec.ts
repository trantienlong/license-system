import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CRON_LOCK_NS, CronLockKey } from '../src/common/cron/cron-lock';
import type { AdminUser, ClientSession } from '../src/generated/prisma/client';
import { TokenCleanupCron } from '../src/modules/admin-auth/token-cleanup.cron';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createClientSession, createCustomer, createDevice } from './support/sales-data';

/*
 * Story 5.1 TCCN 10: cron dọn token hết hạn hằng ngày. Cron tắt trong e2e, test gọi thẳng
 * `cleanup.run()`; đồng hồ giả đứng yên ở NOW.
 */

/** 09/01/2027 03:00 giờ VN. */
const NOW = new Date('2027-01-08T20:00:00.000Z');
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

describe('TokenCleanupCron (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let cleanup: TokenCleanupCron;
  let user: AdminUser;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    cleanup = app.get(TokenCleanupCron);
    user = await createAdminUser(prisma, { username: 'cleanup.staff' });
  });

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.passwordResetToken.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  function nextHash(): string {
    counter += 1;
    return `hash-${String(counter).padStart(59, '0')}`;
  }

  function refreshToken(expiresAt: Date, revokedAt: Date | null = null) {
    return prisma.refreshToken.create({
      data: {
        adminUserId: user.id,
        familyId: randomUUID(),
        tokenHash: nextHash(),
        expiresAt,
        revokedAt,
        createdAt: at(-7 * DAY_MS),
      },
    });
  }

  function resetToken(expiresAt: Date, usedAt: Date | null = null) {
    return prisma.passwordResetToken.create({
      data: { adminUserId: user.id, tokenHash: nextHash(), expiresAt, usedAt },
    });
  }

  const refreshIds = async () =>
    (await prisma.refreshToken.findMany({ select: { id: true } })).map((row) => row.id).sort();
  const resetIds = async () =>
    (await prisma.passwordResetToken.findMany({ select: { id: true } }))
      .map((row) => row.id)
      .sort();

  it('deletes only expired tokens, keeps valid ones (even a revoked refresh token) and never touches ClientSession', async () => {
    const customer = await createCustomer(prisma, { ownerId: user.id, expiresAt: at(30 * DAY_MS) });
    const device = await createDevice(prisma, { customerId: customer.id });
    // Phiên lâu không heartbeat ("Ghi nhớ đăng nhập"): không bị kết thúc hay xóa.
    const session = await createClientSession(prisma, {
      customerId: customer.id,
      deviceId: device.id,
    });
    await prisma.clientSession.update({
      where: { id: session.id },
      data: { startedAt: at(-60 * DAY_MS), lastHeartbeatAt: at(-30 * DAY_MS) },
    });
    const sessionsBefore: ClientSession[] = await prisma.clientSession.findMany();

    const [, , revokedValid, valid] = await Promise.all([
      refreshToken(at(-DAY_MS)),
      // Hết hạn đúng lúc này: `expiresAt <= now` là hết hạn (như refresh).
      refreshToken(NOW),
      refreshToken(at(DAY_MS), at(-HOUR_MS)),
      refreshToken(at(1)),
    ]);
    const [, , resetValid] = await Promise.all([
      resetToken(at(-HOUR_MS), at(-2 * HOUR_MS)),
      resetToken(at(-HOUR_MS)),
      resetToken(at(30 * 60_000)),
    ]);

    await expect(cleanup.run()).resolves.toEqual({ refreshTokens: 2, passwordResetTokens: 2 });

    expect(await refreshIds()).toEqual([revokedValid.id, valid.id].sort());
    expect(await resetIds()).toEqual([resetValid.id]);
    expect(await prisma.refreshToken.findUniqueOrThrow({ where: { id: revokedValid.id } })).toEqual(
      revokedValid,
    );
    expect(await prisma.clientSession.findMany()).toEqual(sessionsBefore);
    expect(sessionsBefore[0]).toMatchObject({ endedAt: null, endReason: null });

    // Chạy lại: không còn gì để xóa.
    await expect(cleanup.run()).resolves.toEqual({ refreshTokens: 0, passwordResetTokens: 0 });
    expect(await refreshIds()).toEqual([revokedValid.id, valid.id].sort());
  });

  it('returns null without deleting anything while another connection holds its lock', async () => {
    const expired = await refreshToken(at(-DAY_MS));
    const other = new PrismaService();
    let unblock: () => void = () => undefined;
    const blocker = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const holding = other.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRON_LOCK_NS}::int4, ${CronLockKey.TOKEN_CLEANUP}::int4)`;
        markLocked();
        await blocker;
      },
      { timeout: 30_000 },
    );
    try {
      await locked;
      await expect(cleanup.run()).resolves.toBeNull();
      expect(await refreshIds()).toEqual([expired.id]);
    } finally {
      unblock();
      await holding;
      await other.$disconnect();
    }

    await expect(cleanup.run()).resolves.toEqual({ refreshTokens: 1, passwordResetTokens: 0 });
    expect(await refreshIds()).toEqual([]);
  });

  it('does nothing on the daily tick with CRON_ENABLED=false (e2e default)', async () => {
    const expired = await refreshToken(at(-DAY_MS));
    await cleanup.daily();
    expect(await refreshIds()).toEqual([expired.id]);
  });
});
