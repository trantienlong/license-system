import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { DestinationStream } from 'pino';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { LOG_DESTINATION } from '../../src/common/logging/logging.module';
import { APP_OPTIONS } from '../../src/main';
import { CLOCK, type Clock } from '../../src/common/time/clock';
import { ENV } from '../../src/config/config.module';
import { loadEnv } from '../../src/config/env';
import { ProbeModule } from './probe.module';

export interface CreateTestAppOptions {
  /** Stream nhận log thay cho stdout (để test đọc log). */
  logDestination?: DestinationStream;
  /** Đồng hồ thay cho giờ hệ thống (ví dụ `FakeClock`, để tua giờ). */
  clock?: Clock;
  /**
   * Bật tác vụ định kỳ (`CRON_ENABLED`, Story 5.1) cho app này: lượt khởi động của
   * `NotificationsCron` chạy trong `app.init()` (chờ bằng `bootRun`). E2E mặc định tắt
   * (`global-setup.ts`).
   */
  cronEnabled?: boolean;
}

/**
 * App đầy đủ như main.ts (AppModule, `APP_OPTIONS`, configureApp), cộng thêm route thử `/api/test-probe/*`.
 * Lưu ý: nestjs-pino giữ một logger gốc cho cả tiến trình (mỗi file e2e là một registry module
 * riêng của Jest), nên mỗi file chỉ nên tạo một app nếu cần đọc log.
 */
export async function createTestApp(
  options: CreateTestAppOptions = {},
): Promise<NestExpressApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule, ProbeModule] });
  if (options.logDestination) {
    builder = builder.overrideProvider(LOG_DESTINATION).useValue(options.logDestination);
  }
  if (options.clock) {
    builder = builder.overrideProvider(CLOCK).useValue(options.clock);
  }
  if (options.cronEnabled !== undefined) {
    builder = builder
      .overrideProvider(ENV)
      .useValue(Object.freeze({ ...loadEnv(process.env), CRON_ENABLED: options.cronEnabled }));
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>(APP_OPTIONS);
  configureApp(app);
  await app.init();
  return app;
}
