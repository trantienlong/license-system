import type { Prisma } from '../../generated/prisma/client';
import { CRON_LOCK_NS, CRON_TX_TIMEOUT_MS, CronLockKey, tryCronLock } from './cron-lock';

function txReturning(rows: unknown[]) {
  const $queryRaw = jest.fn<Promise<unknown[]>, [TemplateStringsArray, ...unknown[]]>(() =>
    Promise.resolve(rows),
  );
  return { tx: { $queryRaw } as unknown as Prisma.TransactionClient, $queryRaw };
}

describe('cron lock', () => {
  it('uses its own namespace "CRON" that fits int4, one key per job', () => {
    expect(CRON_LOCK_NS).toBe(0x43524f4e);
    expect(Buffer.from(CRON_LOCK_NS.toString(16), 'hex').toString('latin1')).toBe('CRON');
    expect(CRON_LOCK_NS).toBeLessThanOrEqual(2 ** 31 - 1);
    expect(CronLockKey).toEqual({ NOTIFICATIONS: 1, TOKEN_CLEANUP: 2 });
    expect(CRON_TX_TIMEOUT_MS).toBe(120_000);
  });

  it.each([
    ['the notifications job', CronLockKey.NOTIFICATIONS],
    ['the token cleanup job', CronLockKey.TOKEN_CLEANUP],
  ])(
    'tries the transaction-level lock of %s with bound parameters, never string concatenation',
    async (_name, key) => {
      const { tx, $queryRaw } = txReturning([{ locked: true }]);

      await expect(tryCronLock(tx, key)).resolves.toBe(true);

      expect($queryRaw).toHaveBeenCalledTimes(1);
      const [strings, ...values] = $queryRaw.mock.calls[0]!;
      expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(
        'SELECT pg_try_advisory_xact_lock(?::int4, ?::int4) AS "locked"',
      );
      expect(values).toEqual([CRON_LOCK_NS, key]);
    },
  );

  it('answers false when another run holds the lock', async () => {
    const { tx } = txReturning([{ locked: false }]);
    await expect(tryCronLock(tx, CronLockKey.NOTIFICATIONS)).resolves.toBe(false);
  });

  it('answers false when the query returns no row', async () => {
    const { tx } = txReturning([]);
    await expect(tryCronLock(tx, CronLockKey.TOKEN_CLEANUP)).resolves.toBe(false);
  });
});
