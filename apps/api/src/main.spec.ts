import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { ENV } from './config/config.module';
import { loadEnv } from './config/env';
import { main } from './main';
import { AdminIoAdapter } from './modules/notifications/admin-io.adapter';

/** Thư mục tạm chứa khóa thử (ngoài repo), xóa sau khi chạy xong. */
const KEY_DIR = mkdtempSync(join(tmpdir(), 'license-main-spec-'));
const KEY_PATH = join(KEY_DIR, 'license_ed25519.pem');

const VALID_ENV = {
  DATABASE_URL: 'postgresql://license:license@localhost:5432/license',
  ADMIN_ORIGIN: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-only-jwt-access-secret-0123456789',
  SETTINGS_ENC_KEY: Buffer.alloc(32, 7).toString('base64'),
  UPLOAD_DIR: '/tmp/license-uploads',
  LICENSE_PRIVATE_KEY_PATH: KEY_PATH,
  PORT: '4123',
};

/** PEM của một khóa (PKCS#8 cho khóa bí mật, SPKI cho khóa công khai). */
function pemOf(type: 'ed25519' | 'rsa', which: 'private' | 'public' = 'private'): string {
  const pair =
    type === 'rsa'
      ? generateKeyPairSync('rsa', { modulusLength: 2048 })
      : generateKeyPairSync('ed25519');
  return which === 'private'
    ? (pair.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string)
    : (pair.publicKey.export({ format: 'pem', type: 'spki' }) as string);
}

/** Ghi `content` vào file mới trong thư mục tạm và trả đường dẫn. */
function keyFile(name: string, content: string): string {
  const path = join(KEY_DIR, name);
  writeFileSync(path, content, { mode: 0o600 });
  return path;
}

beforeAll(() => {
  writeFileSync(KEY_PATH, pemOf('ed25519'), { mode: 0o600 });
});

afterAll(() => {
  rmSync(KEY_DIR, { recursive: true, force: true });
});

/** App giả đủ các hàm configureApp và main gọi tới. */
function fakeApp() {
  const env = loadEnv(VALID_ENV);
  const logger = { log: jest.fn() };
  const app = {
    get: jest.fn((token: unknown) => (token === ENV ? env : token === Logger ? logger : undefined)),
    setGlobalPrefix: jest.fn(),
    set: jest.fn(),
    useLogger: jest.fn(),
    use: jest.fn(),
    enableCors: jest.fn(),
    useWebSocketAdapter: jest.fn(),
    enableShutdownHooks: jest.fn(),
    listen: jest.fn().mockResolvedValue(undefined),
  };
  return { app, logger };
}

describe('api main', () => {
  it.each([[{}], [{ DATABASE_URL: '' }], [{ ADMIN_ORIGIN: 'http://localhost:5173' }]])(
    'exits 1 naming DATABASE_URL without creating Nest (%p)',
    async (env) => {
      const createApp = jest.fn();
      const error = jest.fn();

      await expect(main(env, { error }, createApp)).resolves.toBe(1);

      expect(error).toHaveBeenCalledTimes(1);
      const stderr = String(error.mock.calls[0][0]);
      expect(stderr.split('\n')[0]).toBe('Cấu hình môi trường không hợp lệ:');
      expect(stderr).toContain('- DATABASE_URL: thiếu');
      expect(createApp).not.toHaveBeenCalled();
    },
  );

  it('names every invalid variable', async () => {
    const error = jest.fn();
    const createApp = jest.fn();

    const code = await main(
      { ADMIN_ORIGIN: 'https://admin.example.com/', PORT: 'abc' },
      { error },
      createApp,
    );

    expect(code).toBe(1);
    const stderr = String(error.mock.calls[0][0]);
    expect(stderr).toContain('- PORT:');
    expect(stderr).toContain('- DATABASE_URL: thiếu');
    expect(stderr).toContain('- ADMIN_ORIGIN:');
    expect(stderr).not.toMatch(/\bat \S+ \(/); // không có stack trace
    expect(createApp).not.toHaveBeenCalled();
  });

  it.each(['SETTINGS_ENC_KEY', 'UPLOAD_DIR', 'LICENSE_PRIVATE_KEY_PATH'])(
    'exits 1 naming %s when it is missing',
    async (variable) => {
      const createApp = jest.fn();
      const error = jest.fn();

      await expect(main({ ...VALID_ENV, [variable]: '' }, { error }, createApp)).resolves.toBe(1);

      expect(String(error.mock.calls[0][0])).toContain(`- ${variable}: thiếu`);
      expect(createApp).not.toHaveBeenCalled();
    },
  );

  it('exits 1 when SETTINGS_ENC_KEY is not a 32-byte base64 key', async () => {
    const createApp = jest.fn();
    const error = jest.fn();

    const code = await main({ ...VALID_ENV, SETTINGS_ENC_KEY: 'short' }, { error }, createApp);

    expect(code).toBe(1);
    expect(String(error.mock.calls[0][0])).toContain(
      '- SETTINGS_ENC_KEY: phải là khóa 32 byte mã hóa base64 (44 ký tự)',
    );
    expect(createApp).not.toHaveBeenCalled();
  });

  describe('license signing key (LICENSE_PRIVATE_KEY_PATH)', () => {
    /** Chạy main với env `{ ...VALID_ENV, ...overrides }`, trả mã thoát và stderr. */
    async function run(overrides: Record<string, string | undefined>) {
      const createApp = jest.fn();
      const error = jest.fn();
      const code = await main({ ...VALID_ENV, ...overrides }, { error }, createApp);
      const stderr = error.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');
      return { code, stderr, createApp, error };
    }

    it.each([
      ['not set', undefined],
      ['empty', ''],
    ])('exits 1 naming the variable when it is %s, without creating Nest', async (_name, value) => {
      const { code, stderr, createApp, error } = await run({ LICENSE_PRIVATE_KEY_PATH: value });

      expect(code).toBe(1);
      expect(error).toHaveBeenCalledTimes(1);
      expect(stderr).toBe('Cấu hình môi trường không hợp lệ:\n- LICENSE_PRIVATE_KEY_PATH: thiếu');
      expect(createApp).not.toHaveBeenCalled();
    });

    it('exits 1 naming the variable, the path and generate-keys when the file does not exist', async () => {
      const missing = join(KEY_DIR, 'nope', 'license_ed25519.pem');
      const { code, stderr, createApp } = await run({ LICENSE_PRIVATE_KEY_PATH: missing });

      expect(code).toBe(1);
      expect(stderr.split('\n')).toEqual([
        'Cấu hình môi trường không hợp lệ:',
        `- LICENSE_PRIVATE_KEY_PATH: không có file khóa ở ${missing}. Sinh khóa: pnpm --filter api cli generate-keys`,
      ]);
      expect(createApp).not.toHaveBeenCalled();
    });

    it('resolves a relative path against the working directory', async () => {
      const { code, stderr } = await run({ LICENSE_PRIVATE_KEY_PATH: './keys/khong-co.pem' });

      expect(code).toBe(1);
      expect(stderr).toContain(`không có file khóa ở ${join(process.cwd(), 'keys/khong-co.pem')}`);
    });

    it.each<[string, () => string]>([
      ['an RSA private key', () => pemOf('rsa')],
      ['an Ed25519 public key', () => pemOf('ed25519', 'public')],
      ['garbage', () => 'khong phai khoa\n'.repeat(4)],
    ])('exits 1 without echoing the file when it holds %s', async (name, content) => {
      const pem = content();
      const path = keyFile(`${name.replace(/\W+/g, '-')}.pem`, pem);
      const { code, stderr, createApp, error } = await run({ LICENSE_PRIVATE_KEY_PATH: path });

      expect(code).toBe(1);
      expect(error).toHaveBeenCalledTimes(1);
      expect(stderr).toBe(
        `Cấu hình môi trường không hợp lệ:\n- LICENSE_PRIVATE_KEY_PATH: file ${path} không phải khóa bí mật Ed25519 dạng PEM`,
      );
      expect(stderr).not.toContain('BEGIN');
      expect(stderr).not.toContain('khong phai khoa');
      expect(stderr).not.toMatch(/\bat \S+ \(/); // không có stack trace
      expect(createApp).not.toHaveBeenCalled();
    });

    it('exits 1 without echoing the key when the PEM itself is pasted into the variable', async () => {
      const pem = pemOf('ed25519');
      const { code, stderr, createApp, error } = await run({ LICENSE_PRIVATE_KEY_PATH: pem });

      expect(code).toBe(1);
      expect(error).toHaveBeenCalledTimes(1);
      expect(stderr).toBe(
        'Cấu hình môi trường không hợp lệ:\n- LICENSE_PRIVATE_KEY_PATH: phải là đường dẫn file khóa, không phải nội dung khóa',
      );
      expect(stderr).not.toContain('BEGIN');
      for (const line of pem.split('\n').filter(Boolean)) {
        expect(stderr).not.toContain(line);
      }
      expect(createApp).not.toHaveBeenCalled();
    });

    it('exits 1 when the path is a directory', async () => {
      const dir = join(KEY_DIR, 'a-directory');
      mkdirSync(dir);
      const { code, stderr, createApp } = await run({ LICENSE_PRIVATE_KEY_PATH: dir });

      expect(code).toBe(1);
      expect(stderr).toContain(`- LICENSE_PRIVATE_KEY_PATH: không đọc được file khóa ở ${dir}`);
      expect(createApp).not.toHaveBeenCalled();
    });

    it('exits 1 naming LICENSE_ACTIVE_KID when the kid is invalid', async () => {
      const { code, stderr, createApp } = await run({ LICENSE_ACTIVE_KID: 'k 1' });

      expect(code).toBe(1);
      expect(stderr).toBe(
        'Cấu hình môi trường không hợp lệ:\n- LICENSE_ACTIVE_KID: phải gồm 1–32 ký tự chữ, số, - hoặc _, ví dụ k1',
      );
      expect(createApp).not.toHaveBeenCalled();
    });
  });

  it('creates the app with buffered logs and no Nest body parser, configures it and listens on PORT', async () => {
    const { app, logger } = fakeApp();
    const createApp = jest.fn().mockResolvedValue(app as unknown as NestExpressApplication);
    const error = jest.fn();

    await expect(main(VALID_ENV, { error }, createApp)).resolves.toBe(0);

    // Body parser gắn sau pino-http ở LoggingModule (Story 7.2), không phải body parser của Nest.
    expect(createApp).toHaveBeenCalledWith({ bufferLogs: true, bodyParser: false });
    expect(app.setGlobalPrefix).toHaveBeenCalledWith('api');
    expect(app.set).toHaveBeenCalledWith('trust proxy', 1);
    expect(app.useLogger).toHaveBeenCalledWith(logger);
    expect(app.use).toHaveBeenCalledTimes(2); // helmet, cookie-parser
    expect(app.enableCors).toHaveBeenCalledWith({
      origin: ['http://localhost:5173'],
      credentials: true,
    });
    // Socket.IO (Story 5.2) qua adapter riêng, CORS cũng chỉ ADMIN_ORIGIN.
    expect(app.useWebSocketAdapter).toHaveBeenCalledTimes(1);
    expect(app.useWebSocketAdapter).toHaveBeenCalledWith(expect.any(AdminIoAdapter));
    expect(app.enableShutdownHooks).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledWith(4123);
    expect(error).not.toHaveBeenCalled();
  });
});
