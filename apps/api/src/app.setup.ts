import type { INestApplication } from '@nestjs/common';

/** Cấu hình dùng chung cho main.ts và e2e, để test chạy đúng như ứng dụng thật. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  return app;
}
