import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { resolveTestDatabaseUrl } from './test-db-url';

const API_DIR = resolve(__dirname, '../..');
const REPO_ROOT = resolve(API_DIR, '../..');

/**
 * Nạp .env (nếu có) rồi .env.example (nếu có) ở gốc repo. process.loadEnvFile không ghi đè biến
 * đã có, nên thứ tự ưu tiên là: môi trường > .env > .env.example. Biến thiếu trong .env được
 * .env.example bổ sung (ví dụ DATABASE_URL), để phép kiểm tra trùng DB luôn có đủ hai URL.
 */
function loadRepoEnv(): void {
  for (const name of ['.env', '.env.example']) {
    const file = resolve(REPO_ROOT, name);
    if (existsSync(file)) {
      process.loadEnvFile(file);
    }
  }
}

/**
 * Khóa ký license `k1` cho e2e: sinh mới vào thư mục tạm (ngoài repo, quyền 600) và đặt đè
 * `LICENSE_PRIVATE_KEY_PATH`, `LICENSE_ACTIVE_KID` cho mọi file test (không dùng khóa dev của .env).
 * Thư mục được xóa khi tiến trình Jest kết thúc.
 */
function useTemporaryLicenseKey(): void {
  const dir = mkdtempSync(join(tmpdir(), 'license-e2e-keys-'));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'license_ed25519.pem');
  const { privateKey } = generateKeyPairSync('ed25519');
  writeFileSync(path, privateKey.export({ format: 'pem', type: 'pkcs8' }), {
    mode: 0o600,
    flag: 'wx',
  });
  process.env.LICENSE_PRIVATE_KEY_PATH = path;
  process.env.LICENSE_ACTIVE_KID = 'k1';
}

export default async function globalSetup(): Promise<void> {
  // E2E không in log (đặt trước khi nạp file env, để LOG_LEVEL trong .env không bật log).
  // Test nào cần đọc log tự đặt LOG_LEVEL và ghi log vào stream riêng (logging.e2e-spec.ts).
  process.env.LOG_LEVEL ??= 'silent';
  // E2E không chạy cron (lượt khởi động, lịch mỗi giờ) để kết quả xác định: test gọi thẳng
  // `run()`; test cần cron bật dùng `createTestApp({ cronEnabled: true })`.
  process.env.CRON_ENABLED ??= 'false';
  loadRepoEnv();
  useTemporaryLicenseKey();
  const testUrl = resolveTestDatabaseUrl(process.env);
  // Worker (và PrismaService trong test) đọc DATABASE_URL, nên trỏ nó sang DB test.
  process.env.DATABASE_URL = testUrl;

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl }) });
  try {
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS public CASCADE`;
    await prisma.$executeRaw`CREATE SCHEMA public`;
  } finally {
    await prisma.$disconnect();
  }

  execFileSync(resolve(API_DIR, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'inherit',
  });
}
