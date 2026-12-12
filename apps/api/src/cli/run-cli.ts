import type { PrismaClient } from '../generated/prisma/client';
import { GENERATE_KEYS_SYNOPSIS, generateKeys } from './generate-keys';
import { resetAdminPassword } from './reset-admin-password';
import { seedAdmin } from './seed-admin';

export type CliOutput = Pick<Console, 'log' | 'error'>;

export interface CliDeps {
  prisma: PrismaClient;
  env: NodeJS.ProcessEnv;
  out: CliOutput;
}

export const CLI_USAGE = [
  'Cách dùng: pnpm --filter api cli <lệnh> [đối số]',
  '',
  'Các lệnh:',
  '  seed-admin                        Tạo Admin đầu tiên từ SEED_ADMIN_USERNAME, SEED_ADMIN_PASSWORD, SEED_ADMIN_EMAIL (bỏ qua nếu đã có Admin)',
  '  reset-admin-password <username>   Đặt mật khẩu tạm cho Admin, buộc đổi mật khẩu khi đăng nhập',
  `  ${GENERATE_KEYS_SYNOPSIS}`,
  '                                    Sinh cặp khóa Ed25519 ký license: ghi khóa bí mật (mặc định LICENSE_PRIVATE_KEY_PATH, không ghi đè), in kid (mặc định LICENSE_ACTIVE_KID hoặc k1) và khóa công khai. Không cần DB',
].join('\n');

function usageError(out: CliOutput, reason?: string): number {
  if (reason) {
    out.error(reason);
  }
  out.error(CLI_USAGE);
  return 1;
}

/**
 * Chạy một lệnh CLI và trả mã thoát (0 = thành công). Không đụng tới process, nên e2e gọi được
 * trong tiến trình. Đối số sai thì in cách dùng và trả 1 trước khi chạm DB.
 */
export async function runCli(args: string[], deps: CliDeps): Promise<number> {
  const [command, ...rest] = args;

  let run: () => Promise<number>;
  switch (command) {
    case 'seed-admin':
      if (rest.length > 0) {
        return usageError(deps.out, 'Lệnh seed-admin không nhận đối số.');
      }
      run = () => seedAdmin(deps);
      break;
    case 'reset-admin-password': {
      const username = rest[0]?.trim();
      if (rest.length !== 1 || !username) {
        return usageError(
          deps.out,
          'Lệnh reset-admin-password cần đúng một đối số: username của Admin.',
        );
      }
      run = () => resetAdminPassword(username, deps);
      break;
    }
    case 'generate-keys':
      // Không chạm DB; tự kiểm đối số và tự báo lỗi ghi file.
      run = () => Promise.resolve(generateKeys(rest, deps));
      break;
    case undefined:
      return usageError(deps.out);
    default:
      return usageError(deps.out, `Lệnh không hợp lệ: ${command}`);
  }

  try {
    return await run();
  } catch (err) {
    // Lỗi ngoài dự kiến (ví dụ không kết nối được DB). Không bao giờ chứa mật khẩu: mật khẩu
    // chỉ được băm trước khi gọi DB, Prisma chỉ nhận chuỗi hash.
    deps.out.error(describeFailure(command, err));
    return 1;
  }
}

/** Mã lỗi (ví dụ ECONNREFUSED, P2002) ở dòng đầu: thông điệp của Prisma có thể rỗng khi mất kết nối. */
function describeFailure(command: string, err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : undefined;
  const message = (err instanceof Error ? err.message : String(err)).trim();
  const head = `Lệnh ${command} thất bại${code ? ` (mã lỗi ${code})` : ''}.`;
  return message ? `${head}\n${message}` : head;
}
