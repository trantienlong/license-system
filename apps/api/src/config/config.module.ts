import { Global, Module } from '@nestjs/common';
import { loadEnv } from './env';

/** Token inject cấu hình đã kiểm tra (`Env`). Một nguồn cấu hình cho cả app. */
export const ENV = Symbol('ENV');

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv(process.env) }],
  exports: [ENV],
})
export class ConfigModule {}
