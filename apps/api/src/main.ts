import 'reflect-metadata';
import type { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { EnvValidationError, loadEnv } from './config/env';
import { loadLicenseSigningKey } from './modules/license/license-key';

export type CreateApp = (options: NestApplicationOptions) => Promise<NestExpressApplication>;

export type MainOutput = Pick<Console, 'error'>;

/**
 * Tùy chọn tạo app, dùng chung cho main.ts và e2e.
 * - `bufferLogs`: log lúc khởi động được giữ lại tới khi configureApp gắn logger pino.
 * - `bodyParser: false`: body parser JSON / urlencoded gắn ở `LoggingModule` (sau pino-http, Story
 *   7.2), để request bị body parser từ chối vẫn có `X-Request-Id` và dòng log.
 */
export const APP_OPTIONS: NestApplicationOptions = Object.freeze({
  bufferLogs: true,
  bodyParser: false,
});

const createNestApp: CreateApp = (options) =>
  NestFactory.create<NestExpressApplication>(AppModule, options);

/**
 * Khởi động api. Kiểm tra biến môi trường và file khóa ký license (`LICENSE_PRIVATE_KEY_PATH`)
 * trước khi tạo Nest: sai thì in lỗi ra `out` (không in nội dung khóa) và trả 1.
 * `pnpm dev` / `pnpm start` nạp .env ở gốc repo nếu có; biến đã có trong môi trường được ưu tiên.
 */
export async function main(
  rawEnv: NodeJS.ProcessEnv,
  out: MainOutput,
  createApp: CreateApp = createNestApp,
): Promise<number> {
  let port: number;
  try {
    const env = loadEnv(rawEnv);
    // Thiếu file, không đọc được hay không phải khóa Ed25519 thì dừng trước khi listen (fail fast).
    loadLicenseSigningKey(env.LICENSE_PRIVATE_KEY_PATH, env.LICENSE_ACTIVE_KID);
    port = env.PORT;
  } catch (err) {
    if (err instanceof EnvValidationError) {
      out.error(err.message);
      return 1;
    }
    throw err;
  }

  const app = await createApp(APP_OPTIONS);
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
