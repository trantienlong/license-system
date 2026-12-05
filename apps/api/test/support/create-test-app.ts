import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { DestinationStream } from 'pino';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { LOG_DESTINATION } from '../../src/common/logging/logging.module';
import { ProbeModule } from './probe.module';

export interface CreateTestAppOptions {
  /** Stream nhận log thay cho stdout (để test đọc log). */
  logDestination?: DestinationStream;
}

/**
 * App đầy đủ như main.ts (AppModule + configureApp), cộng thêm route thử `/api/test-probe/*`.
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
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  return app;
}
