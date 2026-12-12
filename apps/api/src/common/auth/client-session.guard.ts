import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  CLIENT_HEADER,
  ErrorCode,
  type ValidationFieldError,
  appVersionSchema,
  fingerprintSchema,
} from '@license-system/shared';
import { PinoLogger } from 'nestjs-pino';
import type { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';
import { clientIp } from '../http/client-ip';
import { ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY } from './allow-client-must-change-password.decorator';
import {
  type ClientRejectionSession,
  type ClientRequest,
  hashSessionToken,
  logClientRejection,
  sessionEndedCode,
} from './client-request';
import { bearerToken } from './jwt-admin.guard';

/** Giá trị header nếu là một chuỗi; mảng hay thiếu thì `undefined` (schema báo sai). */
function headerValue(req: ClientRequest, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return typeof value === 'string' ? value : undefined;
}

/** Kiểm một header bằng schema: hợp lệ thì trả giá trị, sai thì thêm một dòng vào `fields`. */
function checkHeader(
  schema: z.ZodType<string>,
  req: ClientRequest,
  name: string,
  fields: ValidationFieldError[],
): string | undefined {
  const result = schema.safeParse(headerValue(req, name));
  if (result.success) {
    return result.data;
  }
  fields.push({ field: name, message: result.error.issues[0]?.message ?? '' });
  return undefined;
}

/**
 * Xác thực phiên phần mềm của Client API (architecture 7.2, 7.4; Story 3.3). Thứ tự kiểm:
 * 1. `Authorization: Bearer <token>` thiếu, hoặc sha256 của token không khớp phiên nào:
 *    401 `SESSION_REVOKED` (access token web admin cũng vậy).
 * 2. Phiên đã kết thúc: 401 theo `endReason` (`sessionEndedCode`). Thiết bị của phiên đã bị thu hồi:
 *    401 `DEVICE_REVOKED`. Phiên được tìm trước khi kiểm header, nên phiên đã kết thúc luôn nhận 401
 *    dù header sai, và log của lỗi 400 có `sessionId`.
 * 3. `X-Device-Fingerprint` không phải hex chữ thường 64 ký tự, `X-App-Version` không phải semver:
 *    400 `VALIDATION_ERROR`, `details.fields[].field` là tên header (sai cả hai thì có cả hai).
 * 4. Fingerprint khác thiết bị của phiên: 401 `SESSION_REVOKED`.
 * 5. Khách đang bị buộc đổi mật khẩu (`mustChangePassword`, FR-73): 403 `MUST_CHANGE_PASSWORD`
 *    (Story 3.2), trừ route gắn `@AllowClientMustChangePassword()` ở method hoặc class
 *    (`POST /auth/change-password`, `POST /auth/logout`; Story 3.6, architecture 8.5). Metadata chỉ
 *    được tra khi cờ bật. Khách bị buộc đổi mà đã bị khóa / xóa mềm vẫn nhận 403 ở đây (bước 5 đứng
 *    trước envelope `LOCKED` / `DELETED` của service), nên phần mềm đổi mật khẩu trước rồi mới thấy
 *    màn hình khóa.
 * Mỗi lần từ chối ghi một dòng log warn (`logClientRejection`). Guard chỉ đọc DB (một truy vấn
 * phiên kèm thiết bị và cờ của khách): không kết thúc phiên, không chặn khách bị khóa hay đã xóa
 * mềm (service trả envelope `LOCKED` / `DELETED`).
 * Qua được thì gắn `ClientSessionContext` vào `req.clientSession` (`@CurrentClientSession()`).
 */
@Injectable()
export class ClientSessionGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
    private readonly reflector: Reflector,
  ) {
    this.logger.setContext(ClientSessionGuard.name);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ClientRequest>();
    const token = bearerToken(req.headers.authorization);
    const session = token
      ? await this.prisma.clientSession.findUnique({
          where: { tokenHash: hashSessionToken(token) },
          select: {
            id: true,
            customerId: true,
            deviceId: true,
            endedAt: true,
            endReason: true,
            device: { select: { fingerprintHash: true, revokedAt: true } },
            customer: { select: { mustChangePassword: true } },
          },
        })
      : null;
    if (!session) {
      throw this.reject(req, HttpStatus.UNAUTHORIZED, ErrorCode.SESSION_REVOKED);
    }

    const found: ClientRejectionSession = {
      sessionId: session.id,
      customerId: session.customerId,
    };
    if (session.endedAt !== null) {
      throw this.reject(req, HttpStatus.UNAUTHORIZED, sessionEndedCode(session.endReason), found);
    }
    if (session.device.revokedAt !== null) {
      throw this.reject(req, HttpStatus.UNAUTHORIZED, ErrorCode.DEVICE_REVOKED, found);
    }

    const fields: ValidationFieldError[] = [];
    const fingerprint = checkHeader(fingerprintSchema, req, CLIENT_HEADER.FINGERPRINT, fields);
    const appVersion = checkHeader(appVersionSchema, req, CLIENT_HEADER.APP_VERSION, fields);
    if (fingerprint === undefined || appVersion === undefined) {
      throw this.reject(req, HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, found, {
        fields,
      });
    }
    if (fingerprint !== session.device.fingerprintHash) {
      throw this.reject(req, HttpStatus.UNAUTHORIZED, ErrorCode.SESSION_REVOKED, found);
    }
    if (session.customer.mustChangePassword && !this.allowsMustChangePassword(context)) {
      throw this.reject(req, HttpStatus.FORBIDDEN, ErrorCode.MUST_CHANGE_PASSWORD, found);
    }

    req.clientSession = {
      sessionId: session.id,
      customerId: session.customerId,
      deviceId: session.deviceId,
      fingerprint,
      appVersion,
      ip: clientIp(req),
    };
    return true;
  }

  /** Route (method hoặc class) có `@AllowClientMustChangePassword()`. */
  private allowsMustChangePassword(context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  /** Ghi log từ chối rồi trả lỗi để `throw`. */
  private reject(
    req: ClientRequest,
    status: HttpStatus,
    code: ErrorCode,
    session: ClientRejectionSession | null = null,
    details: Record<string, unknown> = {},
  ): AppException {
    const error = new AppException(status, code, details);
    logClientRejection(this.logger, req, error, session);
    return error;
  }
}
