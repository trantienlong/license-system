import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { Response } from 'express';
import type { AdminRequest } from '../auth/admin-request';

interface RequestContext {
  req: AdminRequest;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Gắn request đang chạy vào `AsyncLocalStorage`, để `AuditService` lấy actor, IP, user agent mà
 * service gọi nó không phải truyền request xuống.
 *
 * Đăng ký qua `MiddlewareConsumer` (`AuditModule`): middleware của module chạy trước guard, nên
 * mọi phần sau nó (guard, pipe, handler, service) đều chạy trong ngữ cảnh. Store giữ tham chiếu
 * `req`, nên `req.user` do `JwtAdminGuard` gắn sau vẫn đọc được lúc ghi nhật ký. Request có body
 * JSON cũng giữ được ngữ cảnh (có e2e).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: AdminRequest, _res: Response, next: () => void): void {
    storage.run({ req }, next);
  }
}

/** Request HTTP đang chạy; `undefined` khi ngoài request (CLI, tác vụ nền, lúc khởi động). */
export function currentRequest(): AdminRequest | undefined {
  return storage.getStore()?.req;
}
