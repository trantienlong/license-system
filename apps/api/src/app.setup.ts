import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { ENV } from './config/config.module';
import type { Env } from './config/env';

/** Cấu hình dùng chung cho main.ts và e2e, để test chạy đúng như ứng dụng thật. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const env = app.get<symbol, Env>(ENV);

  app.setGlobalPrefix('api');
  // Một hop proxy (Caddy): req.ip / req.ips lấy IP client từ hop cuối của X-Forwarded-For.
  app.set('trust proxy', 1);
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.use(cookieParser());
  // Mảng, không phải chuỗi: với chuỗi, cors luôn trả đúng chuỗi đó cho mọi origin.
  app.enableCors({ origin: [env.ADMIN_ORIGIN], credentials: true });
  return app;
}
