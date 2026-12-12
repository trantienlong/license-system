import { type ExecutionContext, HttpStatus, createParamDecorator } from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import type { ClientRequest, ClientSessionContext } from './client-request';

/** Phiên phần mềm của request, do `ClientSessionGuard` gắn vào `req.clientSession`. Thiếu thì 401. */
export const CurrentClientSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ClientSessionContext => {
    const session = context.switchToHttp().getRequest<ClientRequest>().clientSession;
    if (!session) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.SESSION_REVOKED);
    }
    return session;
  },
);
