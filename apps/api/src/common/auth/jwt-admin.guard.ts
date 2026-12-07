import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import { AccessTokenService } from './access-token.service';
import { type AdminRequest, toAdminMe } from './admin-request';
import { AdminUserCache } from './admin-user.cache';

const BEARER_PATTERN = /^Bearer +(\S+)$/i;

/** Token trong header `Authorization: Bearer <token>`; null nếu thiếu hoặc sai định dạng. */
export function bearerToken(header: string | undefined): string | null {
  return header ? (BEARER_PATTERN.exec(header)?.[1] ?? null) : null;
}

/**
 * Xác thực web admin bằng access token. Không đăng ký làm APP_GUARD: controller tự gắn
 * `@UseGuards(JwtAdminGuard, RolesGuard)`.
 * - Thiếu token, token sai hoặc hết hạn, user không tồn tại: 401 `UNAUTHORIZED`.
 * - User đã tắt hoặc đã xóa mềm (đọc qua cache 30 giây): 403 `ACCOUNT_DISABLED`.
 * Qua được thì gắn `AdminMe` vào `req.user` (`@CurrentUser()`).
 */
@Injectable()
export class JwtAdminGuard implements CanActivate {
  constructor(
    private readonly accessTokens: AccessTokenService,
    private readonly users: AdminUserCache,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AdminRequest>();
    const token = bearerToken(req.headers.authorization);
    const payload = token ? this.accessTokens.verify(token) : null;
    if (!payload) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }

    const user = await this.users.get(payload.sub);
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    if (!user.isActive || user.deletedAt !== null) {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_DISABLED);
    }

    req.user = toAdminMe(user);
    return true;
  }
}
