import { createHash } from 'node:crypto';
import { CLIENT_HEADER, ErrorCode } from '@license-system/shared';
import type { Request } from 'express';
import type { PinoLogger } from 'nestjs-pino';
import type { SessionEndReason } from '../../generated/prisma/client';
import { clientIp } from '../http/client-ip';

/**
 * Phiên phần mềm đã qua `ClientSessionGuard` (Story 3.3). `fingerprint`, `appVersion` là giá trị
 * header đã kiểm định dạng; `ip` là `clientIp(req)`.
 */
export interface ClientSessionContext {
  sessionId: string;
  customerId: string;
  deviceId: string;
  fingerprint: string;
  appVersion: string;
  ip: string;
}

/**
 * Request của Client API. Phiên gắn ở khóa riêng `clientSession`, không dùng `req.user`:
 * `AuditService` lấy người thực hiện từ `req.user`, khách mà nằm ở đó sẽ ghi sai người thực hiện.
 */
export interface ClientRequest extends Request {
  clientSession?: ClientSessionContext;
}

/** DB lưu sha256 (hex) của token phiên, không lưu token (architecture 7.3 bước 6). */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Mã lỗi 401 của phiên đã kết thúc theo `endReason` (architecture 7.4, 8.5). */
export function sessionEndedCode(endReason: SessionEndReason | null): ErrorCode {
  switch (endReason) {
    case 'DEVICE_REVOKED':
      return ErrorCode.DEVICE_REVOKED;
    case 'PASSWORD_RESET':
      return ErrorCode.PASSWORD_RESET;
    default:
      return ErrorCode.SESSION_REVOKED;
  }
}

/** Header đọc thô cho log bị cắt tới số ký tự này. */
export const CLIENT_LOG_HEADER_MAX_LENGTH = 200;

/** Phần của request mà log từ chối đọc. */
export type ClientRejectionRequest = Pick<Request, 'method' | 'path' | 'headers' | 'ips' | 'ip'>;

/** Lần từ chối: `AppException` đáp ứng kiểu này. */
export interface ClientRejection {
  code: ErrorCode;
  getStatus(): number;
}

/** Phiên tìm được (nếu có) của request bị từ chối. */
export interface ClientRejectionSession {
  sessionId: string;
  customerId: string;
}

/** Giá trị thô của header, cắt `CLIENT_LOG_HEADER_MAX_LENGTH` ký tự; `null` khi thiếu. */
function rawHeader(req: ClientRejectionRequest, name: string): string | null {
  const value = req.headers[name.toLowerCase()];
  const text = Array.isArray(value) ? value.join(', ') : value;
  return typeof text === 'string' ? text.slice(0, CLIENT_LOG_HEADER_MAX_LENGTH) : null;
}

/**
 * Ghi lại một request Client API bị từ chối (FR-75, phương án (a) của Story 3.3): một dòng JSON mức
 * warn, không ghi DB. Không bao giờ ghi token phiên hay `tokenHash`; header `Authorization` không
 * được đọc ở đây.
 */
export function logClientRejection(
  logger: PinoLogger,
  req: ClientRejectionRequest,
  rejection: ClientRejection,
  session?: ClientRejectionSession | null,
): void {
  logger.warn(
    {
      event: 'client_request_rejected',
      code: rejection.code,
      status: rejection.getStatus(),
      method: req.method,
      path: req.path,
      sessionId: session?.sessionId ?? null,
      customerId: session?.customerId ?? null,
      ip: clientIp(req),
      fingerprint: rawHeader(req, CLIENT_HEADER.FINGERPRINT),
      appVersion: rawHeader(req, CLIENT_HEADER.APP_VERSION),
    },
    'Client request rejected',
  );
}
