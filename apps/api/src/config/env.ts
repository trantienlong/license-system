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

export const envSchema = z.object({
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
  DATABASE_URL: z.string(invalid(DATABASE_URL_MESSAGE)).refine(isPostgresUrl, DATABASE_URL_MESSAGE),
  ADMIN_ORIGIN: z.string(invalid(ADMIN_ORIGIN_MESSAGE)).refine(isHttpOrigin, ADMIN_ORIGIN_MESSAGE),
  LOG_LEVEL: z
    .enum(LOG_LEVELS, invalid(`phải là một trong ${LOG_LEVELS.join(', ')}`))
    .default('info'),
});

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
