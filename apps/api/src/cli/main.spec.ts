import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrismaClient } from '../generated/prisma/client';
import { main } from './main';

describe('cli main', () => {
  it.each([[{}], [{ DATABASE_URL: '' }], [{ DATABASE_URL: '  ' }]])(
    'exits 1 naming DATABASE_URL without creating a DB client (%p)',
    async (env) => {
      const createPrisma = jest.fn();
      const error = jest.fn();
      await expect(
        main(['seed-admin'], env, { log: jest.fn(), error }, createPrisma),
      ).resolves.toBe(1);
      expect(error.mock.calls.join('\n')).toContain('DATABASE_URL');
      expect(createPrisma).not.toHaveBeenCalled();
    },
  );

  it('runs generate-keys without DATABASE_URL and without creating a DB client', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'license-cli-main-'));
    try {
      const createPrisma = jest.fn();
      const log = jest.fn();
      const error = jest.fn();
      const path = join(dir, 'k1.pem');

      await expect(
        main(['generate-keys', '--out', path], {}, { log, error }, createPrisma),
      ).resolves.toBe(0);

      expect(createPrisma).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(statSync(path).mode & 0o777).toBe(0o600);
      expect(log.mock.calls.join('\n')).toContain('kid: k1');

      // Chạy lại cùng đích: không ghi đè, vẫn không cần DB.
      await expect(
        main(['generate-keys', '--out', path], {}, { log, error }, createPrisma),
      ).resolves.toBe(1);
      expect(createPrisma).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('connects with the URL from the env argument and always disconnects', async () => {
    const $disconnect = jest.fn().mockResolvedValue(undefined);
    const prisma = { $disconnect } as unknown as PrismaClient;
    const error = jest.fn();
    const createPrisma = jest.fn(() => prisma);
    const code = await main(
      ['nope'],
      { DATABASE_URL: ' postgresql://from-env-arg ' },
      { log: jest.fn(), error },
      createPrisma,
    );
    expect(code).toBe(1);
    expect(createPrisma).toHaveBeenCalledWith('postgresql://from-env-arg');
    expect(error.mock.calls.join('\n')).toContain('Lệnh không hợp lệ: nope');
    expect($disconnect).toHaveBeenCalledTimes(1);
  });
});
