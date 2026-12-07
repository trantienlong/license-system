import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AdminRole, ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import type { AdminRequest } from './admin-request';
import { ROLES_KEY } from './roles.decorator';

/**
 * Kiểm tra vai trò theo `@Roles(...)`. Chạy sau `JwtAdminGuard`.
 * - Chưa có user: 401 `UNAUTHORIZED`.
 * - Không có `@Roles`: mọi user đã đăng nhập đều qua.
 * - Sai vai trò: 403 `FORBIDDEN`. Danh sách rỗng (metadata `[]`) là cấu hình sai nên cũng 403
 *   (fail closed): danh sách rỗng ở method không được mở rộng quyền mà `@Roles` ở class đã giới hạn.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<AdminRequest>().user;
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }

    const roles = this.reflector.getAllAndOverride<AdminRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles === undefined || roles.includes(user.role)) {
      return true;
    }
    throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  }
}
