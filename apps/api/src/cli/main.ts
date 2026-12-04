import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { type CliOutput, runCli } from './run-cli';

/**
 * Điểm vào CLI vận hành: `pnpm --filter api cli <lệnh>` chạy bản build dist/cli/main.js
 * (cần `pnpm build` trước) và nạp .env ở gốc repo nếu có. Biến đã có trong môi trường được ưu tiên.
 */
export async function main(
  argv: string[],
  env: NodeJS.ProcessEnv,
  out: CliOutput,
  createPrisma: (url: string) => PrismaClient = (url) =>
    new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }),
): Promise<number> {
  // Kết nối đúng URL vừa kiểm tra (lấy từ `env`), không đọc lại process.env.
  const url = env.DATABASE_URL?.trim();
  if (!url) {
    out.error(
      'Thiếu biến môi trường DATABASE_URL. Đặt biến (hoặc thêm vào .env ở gốc repo) rồi chạy lại.',
    );
    return 1;
  }

  const prisma = createPrisma(url);
  try {
    return await runCli(argv, { prisma, env, out });
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2), process.env, console).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(`CLI thất bại: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
    },
  );
}
