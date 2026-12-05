import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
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

export default async function globalSetup(): Promise<void> {
  // E2E không in log (đặt trước khi nạp file env, để LOG_LEVEL trong .env không bật log).
  // Test nào cần đọc log tự đặt LOG_LEVEL và ghi log vào stream riêng (logging.e2e-spec.ts).
  process.env.LOG_LEVEL ??= 'silent';
  loadRepoEnv();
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
