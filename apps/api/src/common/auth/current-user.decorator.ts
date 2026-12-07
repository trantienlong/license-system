import { type ExecutionContext, HttpStatus, createParamDecorator } from '@nestjs/common';
import { type AdminMe, ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import type { AdminRequest } from './admin-request';

/** `AdminMe` của người gọi, do `JwtAdminGuard` gắn vào request. Thiếu thì 401. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AdminMe => {
    const user = context.switchToHttp().getRequest<AdminRequest>().user;
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    return user;
  },
);
