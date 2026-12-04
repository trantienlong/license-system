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
