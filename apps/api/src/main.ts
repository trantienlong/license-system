import 'reflect-metadata';
import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { EnvValidationError, loadEnv } from './config/env';

export type CreateApp = (options: NestApplicationOptions) => Promise<NestExpressApplication>;

export type MainOutput = Pick<Console, 'error'>;

const createNestApp: CreateApp = (options) =>
  NestFactory.create<NestExpressApplication>(AppModule, options);

/**
 * Khởi động api. Kiểm tra biến môi trường trước khi tạo Nest: sai thì in lỗi ra `out` và trả 1.
 * `pnpm dev` / `pnpm start` nạp .env ở gốc repo nếu có; biến đã có trong môi trường được ưu tiên.
 */
export async function main(
  rawEnv: NodeJS.ProcessEnv,
  out: MainOutput,
  createApp: CreateApp = createNestApp,
): Promise<number> {
  let port: number;
  try {
    port = loadEnv(rawEnv).PORT;
  } catch (err) {
    if (err instanceof EnvValidationError) {
      out.error(err.message);
      return 1;
    }
    throw err;
  }

  // bufferLogs: log lúc khởi động được giữ lại tới khi configureApp gắn logger pino.
  const app = await createApp({ bufferLogs: true });
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(port);
  return 0;
}

if (require.main === module) {
  main(process.env, console).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      // Lỗi ngoài cấu hình (ví dụ cổng đã bị chiếm): in kèm stack để dễ tìm nguyên nhân.
      console.error('Khởi động api thất bại:', err);
      process.exitCode = 1;
    },
  );
}
