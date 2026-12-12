import { Logger } from '@nestjs/common';
import { CRON_LOCK_NS, CronLockKey } from '../../common/cron/cron-lock';
import type { Env } from '../../config/env';
import type { PrismaService } from '../../prisma/prisma.service';
import { TOKEN_CLEANUP_CRON, TOKEN_CLEANUP_CRON_JOB, TokenCleanupCron } from './token-cleanup.cron';

/** 15/12/2026 03:00 giờ VN. */
const NOW = new Date('2026-12-14T20:00:00.000Z');

function setup({ locked = true, cronEnabled = true } = {}) {
  const steps: string[] = [];
  const tx = {
    $queryRaw: jest.fn<Promise<{ locked: boolean }[]>, [TemplateStringsArray, ...unknown[]]>(() => {
      steps.push('lock');
      return Promise.resolve([{ locked }]);
    }),
    refreshToken: {
      deleteMany: jest.fn(() => {
        steps.push('refresh');
        return Promise.resolve({ count: 3 });
      }),
    },
    passwordResetToken: {
      deleteMany: jest.fn(() => {
        steps.push('reset');
        return Promise.resolve({ count: 2 });
      }),
    },
    clientSession: { deleteMany: jest.fn(), updateMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn<
      Promise<unknown>,
      [(client: typeof tx) => Promise<unknown>, { timeout: number }?]
    >((fn) => fn(tx)),
  };
  const cron = new TokenCleanupCron(prisma as unknown as PrismaService, { now: () => NOW }, {
    CRON_ENABLED: cronEnabled,
  } as Env);
  return { cron, prisma, tx, steps };
}

describe('TokenCleanupCron', () => {
  let logError: jest.SpyInstance;
  let logInfo: jest.SpyInstance;

  beforeEach(() => {
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    logInfo = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs at 03:00 every day as job "token-cleanup"', () => {
    expect(TOKEN_CLEANUP_CRON).toBe('0 3 * * *');
    expect(TOKEN_CLEANUP_CRON_JOB).toBe('token-cleanup');
  });

  it('locks key 2, then deletes only tokens with expiresAt <= now, never touching ClientSession', async () => {
    const ctx = setup();
    await expect(ctx.cron.run()).resolves.toEqual({ refreshTokens: 3, passwordResetTokens: 2 });

    expect(ctx.steps).toEqual(['lock', 'refresh', 'reset']);
    const [strings, ...values] = ctx.tx.$queryRaw.mock.calls[0]!;
    expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(
      'SELECT pg_try_advisory_xact_lock(?::int4, ?::int4) AS "locked"',
    );
    expect(values).toEqual([CRON_LOCK_NS, CronLockKey.TOKEN_CLEANUP]);
    expect(ctx.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 120_000,
    });
    // Không lọc theo `revokedAt` / `usedAt`: token còn hạn (kể cả đã thu hồi) được giữ.
    expect(ctx.tx.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: NOW } },
    });
    expect(ctx.tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: NOW } },
    });
    expect(ctx.tx.clientSession.deleteMany).not.toHaveBeenCalled();
    expect(ctx.tx.clientSession.updateMany).not.toHaveBeenCalled();
  });

  it('returns null without deleting anything when another run holds the lock', async () => {
    const ctx = setup({ locked: false });
    await expect(ctx.cron.run()).resolves.toBeNull();
    expect(ctx.steps).toEqual(['lock']);
  });

  it('logs the number of rows deleted on the daily tick', async () => {
    const ctx = setup();
    await ctx.cron.daily();
    expect(logInfo).toHaveBeenCalledWith(
      'Đã xóa 3 refresh token và 2 token đặt lại mật khẩu hết hạn.',
    );
  });

  it('does nothing on the daily tick when CRON_ENABLED is false', async () => {
    const ctx = setup({ cronEnabled: false });
    await ctx.cron.daily();
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('only logs an error, never throwing', async () => {
    const ctx = setup();
    ctx.tx.refreshToken.deleteMany.mockRejectedValueOnce(new Error('db down') as never);
    await expect(ctx.cron.daily()).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith('Lượt dọn token lỗi: db down', expect.any(String));
  });
});
