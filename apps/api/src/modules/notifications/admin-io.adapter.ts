import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/**
 * IoAdapter của web admin (Story 5.2): CORS của Socket.IO chỉ cho `ADMIN_ORIGIN`, gửi kèm cookie,
 * giống HTTP ở `configureApp`. Origin là mảng, không phải chuỗi: với chuỗi, cors luôn trả đúng chuỗi
 * đó cho mọi origin. Gắn trong `configureApp` bằng `app.useWebSocketAdapter`.
 */
export class AdminIoAdapter extends IoAdapter {
  /** `appOrHttpServer`: app Nest (lấy server HTTP của app) hoặc chính server HTTP, như `IoAdapter`. */
  constructor(
    appOrHttpServer: INestApplicationContext | object,
    private readonly adminOrigin: string,
  ) {
    super(appOrHttpServer);
  }

  override createIOServer(port: number | undefined, options?: Partial<ServerOptions>): Server {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: [this.adminOrigin], credentials: true },
    }) as Server;
  }
}
