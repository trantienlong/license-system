import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { EnvValidationError, SAMPLE_JWT_ACCESS_SECRET, durationToSeconds, loadEnv } from './env';

const SECRET = 'x'.repeat(32);

const VALID = {
  DATABASE_URL: 'postgresql://license:license@localhost:5432/license',
  ADMIN_ORIGIN: 'http://localhost:5173',
  JWT_ACCESS_SECRET: SECRET,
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
      JWT_ACCESS_SECRET: SECRET,
      JWT_ACCESS_TTL: 900,
      REFRESH_TTL_DAYS: 7,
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
      JWT_ACCESS_TTL: '1h',
      REFRESH_TTL_DAYS: '30',
      SEED_ADMIN_PASSWORD: 'not-part-of-the-schema',
    });
    expect(env).toEqual({
      NODE_ENV: 'production',
      PORT: 8080,
      DATABASE_URL: 'postgres://u:p@db:5432/app',
      ADMIN_ORIGIN: 'https://admin.example.com',
      LOG_LEVEL: 'silent',
      JWT_ACCESS_SECRET: SECRET,
      JWT_ACCESS_TTL: 3600,
      REFRESH_TTL_DAYS: 30,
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
    expect(
      loadEnv({ ...VALID, PORT: '', LOG_LEVEL: '', JWT_ACCESS_TTL: ' ', REFRESH_TTL_DAYS: '' }),
    ).toMatchObject({
      PORT: 3000,
      LOG_LEVEL: 'info',
      JWT_ACCESS_TTL: 900,
      REFRESH_TTL_DAYS: 7,
    });
  });

  it('reports every invalid variable on its own line', () => {
    const err = loadError({ ADMIN_ORIGIN: 'https://admin.example.com/' });
    expect(err.message).toBe(
      [
        'Cấu hình môi trường không hợp lệ:',
        '- DATABASE_URL: thiếu',
        '- ADMIN_ORIGIN: phải là origin http(s), ví dụ https://admin.example.com (không có / cuối)',
        '- JWT_ACCESS_SECRET: thiếu',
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

  describe('JWT_ACCESS_SECRET', () => {
    it.each([
      ['not set', undefined],
      ['empty', ''],
    ])('is reported missing when %s', (_name, value) => {
      const err = loadError({ ...VALID, JWT_ACCESS_SECRET: value });
      expect(err.issues).toEqual([{ variable: 'JWT_ACCESS_SECRET', message: 'thiếu' }]);
    });

    it('rejects a secret shorter than 32 characters', () => {
      const err = loadError({ ...VALID, JWT_ACCESS_SECRET: 's'.repeat(31) });
      expect(err.issues).toEqual([
        { variable: 'JWT_ACCESS_SECRET', message: 'phải có ít nhất 32 ký tự' },
      ]);
      expect(err.message).not.toContain('s'.repeat(31));
    });

    it('accepts the sample secret outside production', () => {
      for (const NODE_ENV of [undefined, 'development', 'test']) {
        const env = loadEnv({ ...VALID, NODE_ENV, JWT_ACCESS_SECRET: SAMPLE_JWT_ACCESS_SECRET });
        expect(env.JWT_ACCESS_SECRET).toBe(SAMPLE_JWT_ACCESS_SECRET);
      }
    });

    it('rejects the sample secret in production, together with other invalid variables', () => {
      const err = loadError({
        ...VALID,
        NODE_ENV: 'production',
        DATABASE_URL: undefined,
        JWT_ACCESS_SECRET: SAMPLE_JWT_ACCESS_SECRET,
      });
      expect(err.issues).toEqual([
        { variable: 'DATABASE_URL', message: 'thiếu' },
        {
          variable: 'JWT_ACCESS_SECRET',
          message: 'đang là giá trị mẫu trong .env.example, phải đổi khi chạy production',
        },
      ]);
      expect(err.message).not.toContain(SAMPLE_JWT_ACCESS_SECRET);
    });

    it('matches the value shipped in .env.example', () => {
      const example = parseEnv(
        readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8'),
      );
      expect(example.JWT_ACCESS_SECRET).toBe(SAMPLE_JWT_ACCESS_SECRET);
      expect(SAMPLE_JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32);
    });
  });

  describe('JWT_ACCESS_TTL', () => {
    it.each([
      ['30s', 30],
      ['15m', 900],
      ['2h', 7200],
      ['1d', 86_400],
    ])('converts %p to %p seconds', (value, seconds) => {
      expect(loadEnv({ ...VALID, JWT_ACCESS_TTL: value }).JWT_ACCESS_TTL).toBe(seconds);
    });

    it.each(['0m', '15', '15 m', '15min', '-5m', '1.5h', 'm', '15M', '99999999999999999999d'])(
      'rejects %p',
      (value) => {
        const err = loadError({ ...VALID, JWT_ACCESS_TTL: value });
        expect(err.issues).toEqual([
          {
            variable: 'JWT_ACCESS_TTL',
            message: 'phải là số nguyên dương kèm đơn vị s, m, h hoặc d, ví dụ 15m',
          },
        ]);
      },
    );

    it('defaults to 15 minutes when not set', () => {
      expect(loadEnv(VALID).JWT_ACCESS_TTL).toBe(900);
      expect(durationToSeconds('15m')).toBe(900);
    });
  });

  describe('REFRESH_TTL_DAYS', () => {
    it('defaults to 7 when not set and reads 1 and 365', () => {
      expect(loadEnv(VALID).REFRESH_TTL_DAYS).toBe(7);
      expect(loadEnv({ ...VALID, REFRESH_TTL_DAYS: '1' }).REFRESH_TTL_DAYS).toBe(1);
      expect(loadEnv({ ...VALID, REFRESH_TTL_DAYS: '365' }).REFRESH_TTL_DAYS).toBe(365);
    });

    it.each(['0', '366', '7.5', 'abc', '-1'])('rejects %p', (value) => {
      const err = loadError({ ...VALID, REFRESH_TTL_DAYS: value });
      expect(err.issues).toEqual([
        { variable: 'REFRESH_TTL_DAYS', message: 'phải là số nguyên từ 1 đến 365' },
      ]);
    });
  });

  it('never echoes the rejected value', () => {
    const err = loadError({ ...VALID, DATABASE_URL: 'mysql://user:s3cret@host/db' });
    expect(err.message).not.toContain('s3cret');
  });
});
