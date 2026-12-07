import { Global, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { AuditService } from './audit.service';
import { RequestContextMiddleware } from './request-context';

/**
 * Nhật ký thao tác dùng chung (architecture mục 4, `common/audit`). Toàn cục để mọi module inject
 * `AuditService` mà không phải import. Gắn `RequestContextMiddleware` cho mọi route.
 */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Cú pháp path-to-regexp v8 (Nest 11): `{*splat}` khớp mọi đường dẫn, kể cả gốc.
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
