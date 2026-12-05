import { EnvValidationError, loadEnv } from './env';

const VALID = {
  DATABASE_URL: 'postgresql://license:license@localhost:5432/license',
  ADMIN_ORIGIN: 'http://localhost:5173',
};

/** Gọi loadEnv và trả lỗi nó ném (test thất bại nếu không ném). */
function loadError(raw: Record<string, string | undefined>): EnvValidationError {
  try {
    loadEnv(raw);
  } catch (err) {
    expect(err).toBeInstanceOf(EnvValidationError);
    return err as EnvValidationError;
  }
  throw new Error('loadEnv không ném lỗi');
}

describe('loadEnv', () => {
  it('applies defaults when only the required variables are set', () => {
    expect(loadEnv(VALID)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: VALID.DATABASE_URL,
      ADMIN_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'info',
    });
  });

  it('reads explicit values, coerces PORT and ignores unrelated variables', () => {
    const env = loadEnv({
      ...VALID,
      NODE_ENV: 'production',
      PORT: '8080',
      LOG_LEVEL: 'silent',
      DATABASE_URL: 'postgres://u:p@db:5432/app',
      ADMIN_ORIGIN: 'https://admin.example.com',
      SEED_ADMIN_PASSWORD: 'not-part-of-the-schema',
    });
    expect(env).toEqual({
      NODE_ENV: 'production',
      PORT: 8080,
      DATABASE_URL: 'postgres://u:p@db:5432/app',
      ADMIN_ORIGIN: 'https://admin.example.com',
      LOG_LEVEL: 'silent',
    });
    expect(Object.isFrozen(env)).toBe(true);
  });

  it.each([
    ['not set', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('reports DATABASE_URL as missing when it is %s', (_name, value) => {
    const err = loadError({ ...VALID, DATABASE_URL: value });
    expect(err.message).toBe('Cấu hình môi trường không hợp lệ:\n- DATABASE_URL: thiếu');
    expect(err.issues).toEqual([{ variable: 'DATABASE_URL', message: 'thiếu' }]);
  });

  it('treats an empty optional variable as not set (default applies)', () => {
    expect(loadEnv({ ...VALID, PORT: '', LOG_LEVEL: '' })).toMatchObject({
      PORT: 3000,
      LOG_LEVEL: 'info',
    });
  });

  it('reports every invalid variable on its own line', () => {
    const err = loadError({ ADMIN_ORIGIN: 'https://admin.example.com/' });
    expect(err.message).toBe(
      [
        'Cấu hình môi trường không hợp lệ:',
        '- DATABASE_URL: thiếu',
        '- ADMIN_ORIGIN: phải là origin http(s), ví dụ https://admin.example.com (không có / cuối)',
      ].join('\n'),
    );
  });

  it.each([
    'https://admin.example.com/',
    'https://admin.example.com/app',
    'ftp://admin.example.com',
    'admin.example.com',
    'http://localhost:5173?x=1',
  ])('rejects ADMIN_ORIGIN %p', (origin) => {
    const err = loadError({ ...VALID, ADMIN_ORIGIN: origin });
    expect(err.issues.map((i) => i.variable)).toEqual(['ADMIN_ORIGIN']);
  });

  it.each(['mysql://localhost/db', 'localhost:5432/license', 'http://db'])(
    'rejects DATABASE_URL %p',
    (url) => {
      const err = loadError({ ...VALID, DATABASE_URL: url });
      expect(err.issues).toEqual([
        { variable: 'DATABASE_URL', message: 'phải là URL postgres:// hoặc postgresql://' },
      ]);
    },
  );

  it.each(['abc', '0', '65536', '-1', '3000.5'])('rejects PORT=%p', (port) => {
    const err = loadError({ ...VALID, PORT: port });
    expect(err.issues).toEqual([{ variable: 'PORT', message: 'phải là số nguyên từ 1 đến 65535' }]);
  });

  it('rejects an unknown NODE_ENV and LOG_LEVEL', () => {
    const err = loadError({ ...VALID, NODE_ENV: 'staging', LOG_LEVEL: 'verbose' });
    expect(err.issues.map((i) => i.variable)).toEqual(['NODE_ENV', 'LOG_LEVEL']);
    expect(err.message).toContain('- LOG_LEVEL: phải là một trong');
    expect(err.message).toContain('silent');
  });

  it('never echoes the rejected value', () => {
    const err = loadError({ ...VALID, DATABASE_URL: 'mysql://user:s3cret@host/db' });
    expect(err.message).not.toContain('s3cret');
  });
});
