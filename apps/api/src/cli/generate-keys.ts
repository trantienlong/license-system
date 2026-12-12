import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE,
  LICENSE_KID_PATTERN,
  looksLikeKeyContent,
} from '../config/env';
import { rawPublicKeyBase64 } from '../modules/license/license-key';
import type { CliOutput } from './run-cli';

/** Cú pháp lệnh, dùng trong `CLI_USAGE` và khi đối số sai. */
export const GENERATE_KEYS_SYNOPSIS = 'generate-keys [--kid <kid>] [--out <đường dẫn>]';

export interface GenerateKeysDeps {
  env: NodeJS.ProcessEnv;
  out: CliOutput;
}

const DEFAULT_KID = 'k1';
const KID_RULE = 'phải gồm 1–32 ký tự chữ, số, - hoặc _, ví dụ k1';
const FLAGS = ['--kid', '--out'] as const;
type Flag = (typeof FLAGS)[number];

const USAGE = [
  `Cách dùng: pnpm --filter api cli ${GENERATE_KEYS_SYNOPSIS}`,
  `  --kid   mã khóa, mặc định LICENSE_ACTIVE_KID hoặc ${DEFAULT_KID}`,
  '  --out   file khóa bí mật cần ghi, mặc định LICENSE_PRIVATE_KEY_PATH (tương đối: tính từ apps/api)',
].join('\n');

function usageError(out: CliOutput, reason: string): number {
  out.error(reason);
  out.error(USAGE);
  return 1;
}

function isFlag(value: string): value is Flag {
  return (FLAGS as readonly string[]).includes(value);
}

function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
    ? err.code
    : undefined;
}

/** Lỗi ghi ngoài dự kiến (thiếu quyền, thư mục cha là file, …): nêu đường dẫn và mã lỗi. */
function writeFailure(out: CliOutput, path: string, err: unknown): number {
  const code = errorCode(err);
  out.error(`Không ghi được khóa vào ${path}${code ? ` (mã lỗi ${code})` : ''}.`);
  return 1;
}

/** Chuỗi khác rỗng sau khi trim, hoặc `undefined`. */
function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * `cli generate-keys`: sinh cặp khóa Ed25519 ký license (architecture 8.2), ghi khóa bí mật PEM
 * PKCS#8 với quyền 600 và in `kid` cùng khóa công khai (base64 32 byte thô) để nhúng vào phần mềm.
 * Không cần DB, không ghi đè file đã có (mất khóa đang dùng thì mọi bản phần mềm đã phát hành
 * không xác minh được license), không in khóa bí mật, không ghi nhật ký. Trả mã thoát.
 */
export function generateKeys(args: readonly string[], { env, out }: GenerateKeysDeps): number {
  const values: Partial<Record<Flag, string>> = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]!;
    if (!isFlag(flag)) {
      return usageError(out, `Đối số không hợp lệ: ${flag}`);
    }
    if (values[flag] !== undefined) {
      return usageError(out, `Cờ ${flag} chỉ được dùng một lần.`);
    }
    const value = nonBlank(args[i + 1]);
    if (value === undefined || isFlag(value)) {
      return usageError(out, `Cờ ${flag} cần một giá trị.`);
    }
    values[flag] = value;
  }

  const envKid = nonBlank(env.LICENSE_ACTIVE_KID);
  const kid = values['--kid'] ?? envKid ?? DEFAULT_KID;
  if (!LICENSE_KID_PATTERN.test(kid)) {
    const source = values['--kid'] !== undefined ? '--kid' : 'LICENSE_ACTIVE_KID';
    return usageError(out, `Mã khóa không hợp lệ (${source}): ${KID_RULE}.`);
  }

  const target = values['--out'] ?? nonBlank(env.LICENSE_PRIVATE_KEY_PATH);
  if (target === undefined) {
    out.error(
      'Thiếu đường dẫn ghi khóa: đặt LICENSE_PRIVATE_KEY_PATH (hoặc thêm vào .env ở gốc repo), ' +
        'hoặc chỉ định bằng --out <đường dẫn>.',
    );
    return 1;
  }
  if (looksLikeKeyContent(target)) {
    // Không dùng làm đường dẫn, không in lại giá trị (có thể là khóa bí mật).
    const source = values['--out'] !== undefined ? '--out' : 'LICENSE_PRIVATE_KEY_PATH';
    out.error(`${source} ${KEY_CONTENT_INSTEAD_OF_PATH_MESSAGE}.`);
    return 1;
  }
  const path = resolve(target);

  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  } catch (err) {
    // Kể cả EEXIST: mkdir đệ quy báo EEXIST khi một thư mục cha là file.
    return writeFailure(out, path, err);
  }
  try {
    // `wx`: không ghi đè, kể cả khi tiến trình khác vừa tạo file. chmod lại vì umask có thể bớt quyền.
    writeFileSync(path, pem, { mode: 0o600, flag: 'wx' });
    chmodSync(path, 0o600);
  } catch (err) {
    if (errorCode(err) === 'EEXIST') {
      out.error(
        `Đã có file ở ${path}: không ghi đè để không mất khóa đang dùng. ` +
          'Chọn đường dẫn khác bằng --out <đường dẫn>.',
      );
      return 1;
    }
    return writeFailure(out, path, err);
  }

  out.log(
    `Đã ghi khóa bí mật Ed25519 vào ${path} (quyền 600). ` +
      'Không commit file này; cất một bản sao ngoại tuyến.',
  );
  out.log(`kid: ${kid}`);
  out.log(`publicKey: ${rawPublicKeyBase64(privateKey)}`);
  return 0;
}
