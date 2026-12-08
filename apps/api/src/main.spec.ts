import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { ENV } from './config/config.module';
import { loadEnv } from './config/env';
import { main } from './main';

const VALID_ENV = {
  DATABASE_URL: 'postgresql://license:license@localhost:5432/license',
  ADMIN_ORIGIN: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-only-jwt-access-secret-0123456789',
  SETTINGS_ENC_KEY: Buffer.alloc(32, 7).toString('base64'),
  UPLOAD_DIR: '/tmp/license-uploads',
  PORT: '4123',
};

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

  it.each(['SETTINGS_ENC_KEY', 'UPLOAD_DIR'])(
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

  it('creates the app with buffered logs, configures it and listens on PORT', async () => {
    const { app, logger } = fakeApp();
    const createApp = jest.fn().mockResolvedValue(app as unknown as NestExpressApplication);
    const error = jest.fn();

    await expect(main(VALID_ENV, { error }, createApp)).resolves.toBe(0);

    expect(createApp).toHaveBeenCalledWith({ bufferLogs: true });
    expect(app.setGlobalPrefix).toHaveBeenCalledWith('api');
    expect(app.set).toHaveBeenCalledWith('trust proxy', 1);
    expect(app.useLogger).toHaveBeenCalledWith(logger);
    expect(app.use).toHaveBeenCalledTimes(2); // helmet, cookie-parser
    expect(app.enableCors).toHaveBeenCalledWith({
      origin: ['http://localhost:5173'],
      credentials: true,
    });
    expect(app.enableShutdownHooks).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledWith(4123);
    expect(error).not.toHaveBeenCalled();
  });
});
