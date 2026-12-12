import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import type { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { type ClientRequest, logClientRejection } from '../../common/auth/client-request';
import { AppException } from '../../common/errors/app.exception';
import { ClientRateLimiter } from './client-rate-limiter';

/**
 * 30 request / phút / phiên cho check và heartbeat (FR-76). Đặt sau `ClientSessionGuard`
 * (`@UseGuards(ClientSessionGuard, ClientRateLimitGuard)`), nên chỉ request có phiên hợp lệ được
 * đếm. Bị chặn thì đặt `Retry-After`, ghi log từ chối và trả 429 `RATE_LIMITED`. Giới hạn chung
 * 300 request / phút / IP (`IpThrottlerGuard`) vẫn chạy trước.
 */
@Injectable()
export class ClientRateLimitGuard implements CanActivate {
  constructor(
    private readonly limiter: ClientRateLimiter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ClientRateLimitGuard.name);
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest<ClientRequest>();
    const session = req.clientSession;
    if (!session) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.SESSION_REVOKED);
    }

    const { allowed, retryAfterSec } = this.limiter.hit(session.sessionId);
    if (allowed) {
      return true;
    }
    http.getResponse<Response>().setHeader('Retry-After', String(retryAfterSec));
    const error = new AppException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.RATE_LIMITED);
    logClientRejection(this.logger, req, error, session);
    throw error;
  }
}
