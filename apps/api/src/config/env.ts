import { resolve } from 'node:path';
import type { LevelWithSilent } from 'pino';
import { z } from 'zod';

/**
 * Biến môi trường api dùng. Story dùng biến mới thì thêm vào schema này (và `.env.example`,
 * architecture mục 12). Không thêm biến api chưa đọc tới.
 */

export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const satisfies readonly LevelWithSilent[];

const MISSING = 'thiếu';

/** Thông điệp khi biến có giá trị nhưng sai; biến không đặt thì luôn là "thiếu". */
function invalid(message: string) {
  return { error: (issue: { input?: unknown }) => (issue.input === undefined ? MISSING : message) };
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isPostgresUrl(value: string): boolean {
  const url = parseUrl(value);
  return url !== null && (url.protocol === 'postgres:' || url.protocol === 'postgresql:');
}

/** Origin http(s) đúng dạng trình duyệt gửi trong header Origin: không path, không `/` cuối. */
function isHttpOrigin(value: string): boolean {
  const url = parseUrl(value);
  return (
    url !== null && (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
  );
}

const PORT_MESSAGE = 'phải là số nguyên từ 1 đến 65535';
const DATABASE_URL_MESSAGE = 'phải là URL postgres:// hoặc postgresql://';
const ADMIN_ORIGIN_MESSAGE =
  'phải là origin http(s), ví dụ https://admin.example.com (không có / cuối)';
const JWT_ACCESS_SECRET_MIN_LENGTH = 32;
const JWT_ACCESS_SECRET_MESSAGE = `phải có ít nhất ${JWT_ACCESS_SECRET_MIN_LENGTH} ký tự`;
const JWT_ACCESS_TTL_MESSAGE = 'phải là số nguyên dương kèm đơn vị s, m, h hoặc d, ví dụ 15m';
const REFRESH_TTL_DAYS_MESSAGE = 'phải là số nguyên từ 1 đến 365';
const SAMPLE_IN_PRODUCTION_MESSAGE =
  'đang là giá trị mẫu trong .env.example, phải đổi khi chạy production';
const SETTINGS_ENC_KEY_MESSAGE = 'phải là khóa 32 byte mã hóa base64 (44 ký tự)';
const UPLOAD_DIR_MESSAGE = 'phải là đường dẫn thư mục';
const LICENSE_PRIVATE_KEY_PATH_MESSAGE = 'phải là đường dẫn file khóa bí mật Ed25519 (PEM)';
const LICENSE_ACTIVE_KID_MESSAGE = 'phải gồm 1–32 ký tự chữ, số, - hoặc _, ví dụ k1';
const CRON_ENABLED_MESSAGE = 'phải là true hoặc false';
/** Thông điệp khi biến đường dẫn khóa chứa nội dung khóa. Không bao giờ kèm giá trị. */
export const KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE =
  'phải là đường dẫn file khóa, không phải nội dung khóa';

/**
 * Giá trị trông như nội dung khóa (dán cả PEM vào biến đường dẫn): có xuống dòng hoặc `-----BEGIN`.
 * Giá trị như vậy không được dùng làm đường dẫn hay in ra (lộ khóa bí mật vào log).
 */
export function looksLikeKeyContent(value: string): boolean {
  return /[\r\n]/.test(value) || value.includes('-----BEGIN');
}

/** Mã khóa ký license (`kid` của envelope, architecture 8.1, 8.2): `LICENSE_ACTIVE_KID`, `--kid`. */
export const LICENSE_KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/** 32 byte mã hóa base64 chuẩn: 43 ký tự rồi một dấu `=`. */
const BASE64_32_BYTES_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

/**
 * Giá trị `JWT_ACCESS_SECRET` trong `.env.example`, chỉ dùng khi dev. Production từ chối giá trị
 * này (env.spec.ts kiểm tra hai nơi khớp nhau).
 */
export const SAMPLE_JWT_ACCESS_SECRET = 'dev-only-jwt-access-secret-change-me-before-deploy';

/**
 * Giá trị `SETTINGS_ENC_KEY` trong `.env.example` (base64 của `dev-only-settings-enc-key-32byte`),
 * chỉ dùng khi dev. Production từ chối giá trị này.
 */
export const SAMPLE_SETTINGS_ENC_KEY = 'ZGV2LW9ubHktc2V0dGluZ3MtZW5jLWtleS0zMmJ5dGU=';

const DURATION_PATTERN = /^(\d+)([smhd])$/;
const SECONDS_PER_UNIT = { s: 1, m: 60, h: 3600, d: 86_400 } as const;

/** Đổi `15m`, `1h`, `30s`, `7d` ra số giây. Sai dạng thì trả NaN. */
export function durationToSeconds(value: string): number {
  const match = DURATION_PATTERN.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return Number(match[1]) * SECONDS_PER_UNIT[match[2] as keyof typeof SECONDS_PER_UNIT];
}

function isPositiveSeconds(seconds: number): boolean {
  return Number.isSafeInteger(seconds) && seconds > 0;
}

/** Biến có giá trị mẫu của `.env.example`, bị từ chối khi `NODE_ENV=production`. */
const SAMPLE_VALUES = {
  JWT_ACCESS_SECRET: SAMPLE_JWT_ACCESS_SECRET,
  SETTINGS_ENC_KEY: SAMPLE_SETTINGS_ENC_KEY,
} as const;

function usesSampleInProduction(env: unknown, variable: keyof typeof SAMPLE_VALUES): boolean {
  const values = env as Record<string, unknown>;
  return values.NODE_ENV === 'production' && values[variable] === SAMPLE_VALUES[variable];
}

/**
 * Tùy chọn của refine từ chối giá trị mẫu. Kiểm tra cần hai biến (`NODE_ENV` và biến có giá trị
 * mẫu); `when` cho nó chạy cả khi biến khác sai, để mọi lỗi được báo một lần. Thông điệp không
 * chứa giá trị.
 */
function sampleInProductionIssue(variable: keyof typeof SAMPLE_VALUES) {
  return {
    path: [variable],
    message: SAMPLE_IN_PRODUCTION_MESSAGE,
    when: (payload: { value: unknown }) => usesSampleInProduction(payload.value, variable),
  };
}

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(
        ['development', 'test', 'production'],
        invalid('phải là development, test hoặc production'),
      )
      .default('development'),
    PORT: z.coerce
      .number(invalid(PORT_MESSAGE))
      .int(PORT_MESSAGE)
      .min(1, PORT_MESSAGE)
      .max(65535, PORT_MESSAGE)
      .default(3000),
    DATABASE_URL: z
      .string(invalid(DATABASE_URL_MESSAGE))
      .refine(isPostgresUrl, DATABASE_URL_MESSAGE),
    ADMIN_ORIGIN: z
      .string(invalid(ADMIN_ORIGIN_MESSAGE))
      .refine(isHttpOrigin, ADMIN_ORIGIN_MESSAGE),
    LOG_LEVEL: z
      .enum(LOG_LEVELS, invalid(`phải là một trong ${LOG_LEVELS.join(', ')}`))
      .default('info'),
    JWT_ACCESS_SECRET: z
      .string(invalid(JWT_ACCESS_SECRET_MESSAGE))
      .min(JWT_ACCESS_SECRET_MIN_LENGTH, JWT_ACCESS_SECRET_MESSAGE),
    /** Thời gian sống của access token, dạng `15m`. Sau khi kiểm tra là số giây. */
    JWT_ACCESS_TTL: z
      .string(invalid(JWT_ACCESS_TTL_MESSAGE))
      .transform(durationToSeconds)
      .refine(isPositiveSeconds, JWT_ACCESS_TTL_MESSAGE)
      .prefault('15m'),
    REFRESH_TTL_DAYS: z.coerce
      .number(invalid(REFRESH_TTL_DAYS_MESSAGE))
      .int(REFRESH_TTL_DAYS_MESSAGE)
      .min(1, REFRESH_TTL_DAYS_MESSAGE)
      .max(365, REFRESH_TTL_DAYS_MESSAGE)
      .default(7),
    /** Khóa AES-256-GCM mã hóa mật khẩu SMTP lưu trong DB. Giữ dạng chuỗi base64. */
    SETTINGS_ENC_KEY: z
      .string(invalid(SETTINGS_ENC_KEY_MESSAGE))
      .regex(BASE64_32_BYTES_PATTERN, SETTINGS_ENC_KEY_MESSAGE),
    /** Thư mục của FileStorage bản local. Sau khi kiểm tra là đường dẫn tuyệt đối. */
    UPLOAD_DIR: z.string(invalid(UPLOAD_DIR_MESSAGE)).transform((value) => resolve(value)),
    /**
     * File PEM (PKCS#8) khóa bí mật Ed25519 ký envelope license. Sau khi kiểm tra là đường dẫn
     * tuyệt đối; nội dung file được kiểm khi khởi động (`loadLicenseSigningKey`, main.ts).
     */
    LICENSE_PRIVATE_KEY_PATH: z
      .string(invalid(LICENSE_PRIVATE_KEY_PATH_MESSAGE))
      .refine((value) => !looksLikeKeyContent(value), KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE)
      .transform((value) => resolve(value)),
    /** `kid` của khóa đang ký (xoay khóa: đổi sang `k2`, architecture 8.2). */
    LICENSE_ACTIVE_KID: z
      .string(invalid(LICENSE_ACTIVE_KID_MESSAGE))
      .regex(LICENSE_KID_PATTERN, LICENSE_ACTIVE_KID_MESSAGE)
      .default('k1'),
    /**
     * Bật tác vụ định kỳ (Story 5.1: thông báo mỗi giờ và khi khởi động, dọn token hết hạn hằng
     * ngày). Chỉ nhận `true` / `false`, mặc định true. E2E đặt false để kết quả xác định (test gọi
     * thẳng lượt chạy). Sau khi kiểm tra là boolean.
     */
    CRON_ENABLED: z
      .enum(['true', 'false'], invalid(CRON_ENABLED_MESSAGE))
      .transform((value) => value === 'true')
      .prefault('true'),
  })
  .refine(
    (env) => !usesSampleInProduction(env, 'JWT_ACCESS_SECRET'),
    sampleInProductionIssue('JWT_ACCESS_SECRET'),
  )
  .refine(
    (env) => !usesSampleInProduction(env, 'SETTINGS_ENC_KEY'),
    sampleInProductionIssue('SETTINGS_ENC_KEY'),
  );

export type Env = Readonly<z.output<typeof envSchema>>;

export interface EnvIssue {
  variable: string;
  message: string;
}

/** Cấu hình môi trường sai. `message` có một dòng tiêu đề và một dòng cho mỗi biến sai. */
export class EnvValidationError extends Error {
  constructor(readonly issues: readonly EnvIssue[]) {
    super(
      [
        'Cấu hình môi trường không hợp lệ:',
        ...issues.map(({ variable, message }) => `- ${variable}: ${message}`),
      ].join('\n'),
    );
    this.name = 'EnvValidationError';
  }
}

/**
 * Đọc và kiểm tra biến môi trường. Chuỗi rỗng (hoặc chỉ có khoảng trắng) coi như không đặt,
 * nên biến bắt buộc để trống được báo là thiếu. Sai thì ném `EnvValidationError`.
 */
export function loadEnv(raw: Readonly<Record<string, string | undefined>>): Env {
  const input: Record<string, string | undefined> = {};
  for (const key of Object.keys(envSchema.shape)) {
    const value = raw[key];
    input[key] = value === undefined || value.trim() === '' ? undefined : value;
  }

  const result = envSchema.safeParse(input);
  if (result.success) {
    return Object.freeze(result.data);
  }

  // Một dòng cho mỗi biến, theo thứ tự khai báo trong schema.
  const byVariable = new Map<string, string>();
  for (const issue of result.error.issues) {
    const variable = String(issue.path[0] ?? '');
    if (!byVariable.has(variable)) {
      byVariable.set(variable, issue.message);
    }
  }
  const issues = Object.keys(envSchema.shape)
    .filter((key) => byVariable.has(key))
    .map((variable) => ({ variable, message: byVariable.get(variable)! }));
  throw new EnvValidationError(issues);
}
