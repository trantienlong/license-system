import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrismaClient } from '../generated/prisma/client';
import { CLI_USAGE, type CliDeps, runCli } from './run-cli';

/** Prisma giả: chạm vào bất kỳ thuộc tính nào cũng ném lỗi, để chứng minh lệnh không đụng DB. */
function untouchablePrisma(): { prisma: PrismaClient; touched: string[] } {
  const touched: string[] = [];
  const prisma = new Proxy(
    {},
    {
      get(_target, prop) {
        touched.push(String(prop));
        throw new Error(`DB touched: ${String(prop)}`);
      },
    },
  ) as PrismaClient;
  return { prisma, touched };
}

function makeDeps(): { deps: CliDeps; touched: string[]; log: jest.Mock; error: jest.Mock } {
  const { prisma, touched } = untouchablePrisma();
  const log = jest.fn();
  const error = jest.fn();
  return { deps: { prisma, env: {}, out: { log, error } }, touched, log, error };
}

function stderr(error: jest.Mock): string {
  return error.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');
}

describe('runCli', () => {
  it('prints usage and exits 1 when no command is given', async () => {
    const { deps, touched, log, error } = makeDeps();
    await expect(runCli([], deps)).resolves.toBe(1);
    expect(stderr(error)).toContain(CLI_USAGE);
    expect(log).not.toHaveBeenCalled();
    expect(touched).toEqual([]);
  });

  it.each([['nope'], ['--help'], ['SEED-ADMIN'], ['GENERATE-KEYS']])(
    'prints the unknown command and usage, exits 1 (%s)',
    async (command) => {
      const { deps, touched, error } = makeDeps();
      await expect(runCli([command], deps)).resolves.toBe(1);
      expect(stderr(error)).toContain(`Lệnh không hợp lệ: ${command}`);
      expect(stderr(error)).toContain('seed-admin');
      expect(stderr(error)).toContain('reset-admin-password <username>');
      expect(stderr(error)).toContain('generate-keys [--kid <kid>] [--out <đường dẫn>]');
      expect(touched).toEqual([]);
    },
  );

  describe('generate-keys', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'license-run-cli-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('writes the key and prints kid and public key without touching the DB', async () => {
      const { deps, touched, log, error } = makeDeps();
      const path = join(dir, 'k2.pem');

      await expect(runCli(['generate-keys', '--kid', 'k2', '--out', path], deps)).resolves.toBe(0);

      expect(statSync(path).mode & 0o777).toBe(0o600);
      const stdout = log.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');
      expect(stdout).toMatch(/^kid: k2$/m);
      expect(stdout).toMatch(/^publicKey: [A-Za-z0-9+/]{43}=$/m);
      expect(error).not.toHaveBeenCalled();
      expect(touched).toEqual([]);
    });

    it('rejects bad arguments with usage, exit 1, without touching the DB', async () => {
      const { deps, touched, error } = makeDeps();
      await expect(runCli(['generate-keys', '--nope'], deps)).resolves.toBe(1);
      expect(stderr(error)).toContain('Đối số không hợp lệ: --nope');
      expect(touched).toEqual([]);
    });
  });

  it.each([[[]], [['']], [['   ']], [['admin', 'extra']]])(
    'rejects reset-admin-password with bad arguments %p',
    async (rest) => {
      const { deps, touched, log, error } = makeDeps();
      await expect(runCli(['reset-admin-password', ...rest], deps)).resolves.toBe(1);
      expect(stderr(error)).toContain('username');
      expect(stderr(error)).toContain(CLI_USAGE);
      expect(log).not.toHaveBeenCalled();
      expect(touched).toEqual([]);
    },
  );

  it('rejects seed-admin with extra arguments', async () => {
    const { deps, touched, error } = makeDeps();
    await expect(runCli(['seed-admin', 'admin'], deps)).resolves.toBe(1);
    expect(stderr(error)).toContain(CLI_USAGE);
    expect(touched).toEqual([]);
  });

  it('rejects seed-admin before touching the DB when variables are missing', async () => {
    const { deps, touched, error } = makeDeps();
    await expect(runCli(['seed-admin'], deps)).resolves.toBe(1);
    expect(stderr(error)).toContain('SEED_ADMIN_USERNAME');
    expect(stderr(error)).toContain('SEED_ADMIN_PASSWORD');
    expect(touched).toEqual([]);
  });

  it('turns an unexpected error into exit code 1 with a message', async () => {
    const { deps, error } = makeDeps();
    await expect(runCli(['reset-admin-password', 'admin'], deps)).resolves.toBe(1);
    expect(stderr(error)).toMatch(/^Lệnh reset-admin-password thất bại\.\nDB touched: adminUser/);
  });

  it('shows the error code when the DB error has an empty message', async () => {
    const refused = Object.assign(new Error(''), { code: 'ECONNREFUSED' });
    const prisma = {
      adminUser: { findFirst: jest.fn().mockRejectedValue(refused) },
    } as unknown as PrismaClient;
    const error = jest.fn();
    await expect(
      runCli(['reset-admin-password', 'admin'], {
        prisma,
        env: {},
        out: { log: jest.fn(), error },
      }),
    ).resolves.toBe(1);
    expect(stderr(error)).toBe('Lệnh reset-admin-password thất bại (mã lỗi ECONNREFUSED).');
  });
});
