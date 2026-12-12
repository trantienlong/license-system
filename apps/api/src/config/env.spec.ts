import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import {
  EnvValidationError,
  KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE,
  LICENSE_KID_PATTERN,
  SAMPLE_JWT_ACCESS_SECRET,
  SAMPLE_SETTINGS_ENC_KEY,
  durationToSeconds,
  loadEnv,
  looksLikeKeyContent,
} from './env';

const SECRET = 'x'.repeat(32);
const ENC_KEY = randomBytes(32).toString('base64');
const UPLOAD_DIR = '/data/uploads';
const KEY_PATH = '/run/keys/license_ed25519.pem';

const VALID = {
  DATABASE_URL: 'postgresql://license:license@localhost:5432/license',
  ADMIN_ORIGIN: 'http://localhost:5173',
  JWT_ACCESS_SECRET: SECRET,
  SETTINGS_ENC_KEY: ENC_KEY,
  UPLOAD_DIR,
  LICENSE_PRIVATE_KEY_PATH: KEY_PATH,
};

function readEnvExample(): Record<string, string | undefined> {
  return parseEnv(readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8'));
}

const SAMPLE_MESSAGE = 'đang là giá trị mẫu trong .env.example, phải đổi khi chạy production';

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
      SETTINGS_ENC_KEY: ENC_KEY,
      UPLOAD_DIR,
      LICENSE_PRIVATE_KEY_PATH: KEY_PATH,
      LICENSE_ACTIVE_KID: 'k1',
      CRON_ENABLED: true,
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
      LICENSE_ACTIVE_KID: 'k2',
      CRON_ENABLED: 'false',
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
      SETTINGS_ENC_KEY: ENC_KEY,
      UPLOAD_DIR,
      LICENSE_PRIVATE_KEY_PATH: KEY_PATH,
      LICENSE_ACTIVE_KID: 'k2',
      CRON_ENABLED: false,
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
      loadEnv({
        ...VALID,
        PORT: '',
        LOG_LEVEL: '',
        JWT_ACCESS_TTL: ' ',
        REFRESH_TTL_DAYS: '',
        LICENSE_ACTIVE_KID: '',
        CRON_ENABLED: '',
      }),
    ).toMatchObject({
      PORT: 3000,
      LOG_LEVEL: 'info',
      JWT_ACCESS_TTL: 900,
      REFRESH_TTL_DAYS: 7,
      LICENSE_ACTIVE_KID: 'k1',
      CRON_ENABLED: true,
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
        '- SETTINGS_ENC_KEY: thiếu',
        '- UPLOAD_DIR: thiếu',
        '- LICENSE_PRIVATE_KEY_PATH: thiếu',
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
          message: SAMPLE_MESSAGE,
        },
      ]);
      expect(err.message).not.toContain(SAMPLE_JWT_ACCESS_SECRET);
    });

    it('matches the value shipped in .env.example', () => {
      const example = readEnvExample();
      expect(example.JWT_ACCESS_SECRET).toBe(SAMPLE_JWT_ACCESS_SECRET);
      expect(SAMPLE_JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32);
    });
  });

  describe('SETTINGS_ENC_KEY', () => {
    const KEY_MESSAGE = 'phải là khóa 32 byte mã hóa base64 (44 ký tự)';

    it.each([
      ['not set', undefined],
      ['empty', ''],
      ['blank', '  '],
    ])('is reported missing when %s', (_name, value) => {
      const err = loadError({ ...VALID, SETTINGS_ENC_KEY: value });
      expect(err.issues).toEqual([{ variable: 'SETTINGS_ENC_KEY', message: 'thiếu' }]);
    });

    it.each([
      ['16 bytes', randomBytes(16).toString('base64')],
      ['31 bytes', randomBytes(31).toString('base64')],
      ['33 bytes', randomBytes(33).toString('base64')],
      ['64 bytes', randomBytes(64).toString('base64')],
      ['base64url without padding', 'ZGV2LW9ubHktc2V0dGluZ3MtZW5jLWtleS0zMmJ5dGU'],
      ['base64url characters', `${'-_'.repeat(21)}A=`],
      ['hex', randomBytes(32).toString('hex')],
      ['a 44-character passphrase', 'p'.repeat(44)],
    ])('rejects a key of %s without echoing it', (_name, value) => {
      const err = loadError({ ...VALID, SETTINGS_ENC_KEY: value });
      expect(err.issues).toEqual([{ variable: 'SETTINGS_ENC_KEY', message: KEY_MESSAGE }]);
      expect(err.message).not.toContain(value);
    });

    it('accepts any 32-byte base64 key and keeps it as a string', () => {
      for (let i = 0; i < 20; i += 1) {
        const key = randomBytes(32).toString('base64');
        const env = loadEnv({ ...VALID, SETTINGS_ENC_KEY: key });
        expect(env.SETTINGS_ENC_KEY).toBe(key);
        expect(Buffer.from(env.SETTINGS_ENC_KEY, 'base64')).toHaveLength(32);
      }
    });

    it('accepts the sample key outside production', () => {
      for (const NODE_ENV of [undefined, 'development', 'test']) {
        const env = loadEnv({ ...VALID, NODE_ENV, SETTINGS_ENC_KEY: SAMPLE_SETTINGS_ENC_KEY });
        expect(env.SETTINGS_ENC_KEY).toBe(SAMPLE_SETTINGS_ENC_KEY);
      }
    });

    it('rejects the sample key in production without echoing it, together with the JWT sample', () => {
      const err = loadError({
        ...VALID,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: SAMPLE_JWT_ACCESS_SECRET,
        SETTINGS_ENC_KEY: SAMPLE_SETTINGS_ENC_KEY,
      });
      expect(err.issues).toEqual([
        { variable: 'JWT_ACCESS_SECRET', message: SAMPLE_MESSAGE },
        { variable: 'SETTINGS_ENC_KEY', message: SAMPLE_MESSAGE },
      ]);
      expect(err.message).not.toContain(SAMPLE_SETTINGS_ENC_KEY);
    });

    it('matches the value shipped in .env.example: 32 bytes of a dev-only marker', () => {
      expect(readEnvExample().SETTINGS_ENC_KEY).toBe(SAMPLE_SETTINGS_ENC_KEY);
      const raw = Buffer.from(SAMPLE_SETTINGS_ENC_KEY, 'base64');
      expect(raw).toHaveLength(32);
      expect(raw.toString('utf8')).toBe('dev-only-settings-enc-key-32byte');
    });
  });

  describe('UPLOAD_DIR', () => {
    it.each([
      ['not set', undefined],
      ['empty', ''],
    ])('is reported missing when %s', (_name, value) => {
      const err = loadError({ ...VALID, UPLOAD_DIR: value });
      expect(err.issues).toEqual([{ variable: 'UPLOAD_DIR', message: 'thiếu' }]);
    });

    it('keeps an absolute path', () => {
      expect(loadEnv({ ...VALID, UPLOAD_DIR: '/data/uploads' }).UPLOAD_DIR).toBe('/data/uploads');
    });

    it('resolves a relative path against the working directory of the api', () => {
      expect(loadEnv({ ...VALID, UPLOAD_DIR: './uploads' }).UPLOAD_DIR).toBe(
        resolve(process.cwd(), 'uploads'),
      );
      expect(loadEnv({ ...VALID, UPLOAD_DIR: 'a/../b' }).UPLOAD_DIR).toBe(
        resolve(process.cwd(), 'b'),
      );
    });

    it('ships ./uploads in .env.example', () => {
      expect(readEnvExample().UPLOAD_DIR).toBe('./uploads');
    });
  });

  describe('LICENSE_PRIVATE_KEY_PATH', () => {
    it.each([
      ['not set', undefined],
      ['empty', ''],
      ['blank', '  '],
    ])('is reported missing when %s', (_name, value) => {
      const err = loadError({ ...VALID, LICENSE_PRIVATE_KEY_PATH: value });
      expect(err.issues).toEqual([{ variable: 'LICENSE_PRIVATE_KEY_PATH', message: 'thiếu' }]);
      expect(err.message).toBe(
        'Cấu hình môi trường không hợp lệ:\n- LICENSE_PRIVATE_KEY_PATH: thiếu',
      );
    });

    it('keeps an absolute path', () => {
      expect(loadEnv(VALID).LICENSE_PRIVATE_KEY_PATH).toBe(KEY_PATH);
    });

    it('resolves a relative path against the working directory of the api', () => {
      expect(
        loadEnv({ ...VALID, LICENSE_PRIVATE_KEY_PATH: './keys/license_ed25519.pem' })
          .LICENSE_PRIVATE_KEY_PATH,
      ).toBe(resolve(process.cwd(), 'keys/license_ed25519.pem'));
    });

    describe('pasted key content instead of a path', () => {
      const pem = generateKeyPairSync('ed25519').privateKey.export({
        format: 'pem',
        type: 'pkcs8',
      }) as string;
      const body = pem.split('\n')[1]!;

      it.each([
        ['the whole PEM', pem],
        ['the PEM without line breaks', pem.replace(/\n/g, ' ')],
        ['the base64 body split over lines', `${body.slice(0, 20)}\n${body.slice(20)}`],
      ])('rejects %s without echoing it', (_name, value) => {
        const err = loadError({ ...VALID, LICENSE_PRIVATE_KEY_PATH: value });

        expect(err.issues).toEqual([
          { variable: 'LICENSE_PRIVATE_KEY_PATH', message: KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE },
        ]);
        expect(err.message).toBe(
          `Cấu hình môi trường không hợp lệ:\n- LICENSE_PRIVATE_KEY_PATH: ${KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE}`,
        );
        expect(err.message).not.toContain('BEGIN');
        for (const line of pem.split('\n').filter(Boolean)) {
          expect(err.message).not.toContain(line);
        }
        expect(err.message).not.toContain(body.slice(0, 20));
      });

      it('tells key content apart from paths', () => {
        expect(looksLikeKeyContent(pem)).toBe(true);
        expect(looksLikeKeyContent('-----BEGIN PRIVATE KEY-----')).toBe(true);
        expect(looksLikeKeyContent('./keys/k.pem\r')).toBe(true);
        for (const path of ['./keys/license_ed25519.pem', '/run/keys/k-1.pem', 'C:\\keys\\k.pem']) {
          expect(looksLikeKeyContent(path)).toBe(false);
        }
      });
    });

    it('ships ./keys/license_ed25519.pem in .env.example', () => {
      expect(readEnvExample().LICENSE_PRIVATE_KEY_PATH).toBe('./keys/license_ed25519.pem');
    });
  });

  describe('LICENSE_ACTIVE_KID', () => {
    const KID_MESSAGE = 'phải gồm 1–32 ký tự chữ, số, - hoặc _, ví dụ k1';

    it('defaults to k1 when not set and reads k2', () => {
      expect(loadEnv(VALID).LICENSE_ACTIVE_KID).toBe('k1');
      expect(loadEnv({ ...VALID, LICENSE_ACTIVE_KID: 'k2' }).LICENSE_ACTIVE_KID).toBe('k2');
      const longest = 'K_-9'.repeat(8);
      expect(loadEnv({ ...VALID, LICENSE_ACTIVE_KID: longest }).LICENSE_ACTIVE_KID).toBe(longest);
    });

    it.each(['k 1', ' k1', 'k1 ', 'k/1', 'k.1', 'khóa', 'k'.repeat(33)])('rejects %p', (kid) => {
      const err = loadError({ ...VALID, LICENSE_ACTIVE_KID: kid });
      expect(err.issues).toEqual([{ variable: 'LICENSE_ACTIVE_KID', message: KID_MESSAGE }]);
      expect(err.message).toBe(
        `Cấu hình môi trường không hợp lệ:\n- LICENSE_ACTIVE_KID: ${KID_MESSAGE}`,
      );
      expect(LICENSE_KID_PATTERN.test(kid)).toBe(false);
    });

    it('is commented out in .env.example (default k1)', () => {
      expect(readEnvExample().LICENSE_ACTIVE_KID).toBeUndefined();
      expect(readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8')).toMatch(
        /^# LICENSE_ACTIVE_KID=k1$/m,
      );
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

  describe('CRON_ENABLED', () => {
    const CRON_MESSAGE = 'phải là true hoặc false';

    it('defaults to true when not set, empty or blank, and reads true and false', () => {
      expect(loadEnv(VALID).CRON_ENABLED).toBe(true);
      expect(loadEnv({ ...VALID, CRON_ENABLED: '' }).CRON_ENABLED).toBe(true);
      expect(loadEnv({ ...VALID, CRON_ENABLED: '  ' }).CRON_ENABLED).toBe(true);
      expect(loadEnv({ ...VALID, CRON_ENABLED: 'true' }).CRON_ENABLED).toBe(true);
      expect(loadEnv({ ...VALID, CRON_ENABLED: 'false' }).CRON_ENABLED).toBe(false);
    });

    it.each(['0', '1', 'yes', 'no', 'TRUE', 'False', ' true', 'off'])('rejects %p', (value) => {
      const err = loadError({ ...VALID, CRON_ENABLED: value });
      expect(err.issues).toEqual([{ variable: 'CRON_ENABLED', message: CRON_MESSAGE }]);
      expect(err.message).toBe(
        `Cấu hình môi trường không hợp lệ:\n- CRON_ENABLED: ${CRON_MESSAGE}`,
      );
    });

    it('is commented out in .env.example (default true)', () => {
      expect(readEnvExample().CRON_ENABLED).toBeUndefined();
      expect(readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8')).toMatch(
        /^# CRON_ENABLED=true$/m,
      );
    });
  });

  it('never echoes the rejected value', () => {
    const err = loadError({ ...VALID, DATABASE_URL: 'mysql://user:s3cret@host/db' });
    expect(err.message).not.toContain('s3cret');
  });
});
