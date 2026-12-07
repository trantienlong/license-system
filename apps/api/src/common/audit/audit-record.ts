import type { AuditAction, AuditEntityType } from '@license-system/shared';
import { Prisma } from '../../generated/prisma/client';
import type { AdminRequest } from '../auth/admin-request';
import { clientIp } from '../http/client-ip';

/** Giá trị thay cho trường nhạy cảm. Khóa vẫn giữ để biết trường đó có trong dữ liệu. */
export const REDACTED = '[REDACTED]';

/** Giá trị thay cho tham chiếu vòng (object chứa chính nó), để không lặp vô hạn. */
export const CIRCULAR = '[Circular]';

/** Cùng giới hạn với `userAgent` của refresh token (`admin-auth.controller.ts`). */
export const AUDIT_USER_AGENT_MAX_LENGTH = 512;

/** Lưu địa chỉ IPv6 đầy đủ (/128), không gộp theo subnet như throttler. */
export const AUDIT_IPV6_PREFIX = 128;

const IPV6_PREFIX_SUFFIX = `/${AUDIT_IPV6_PREFIX}`;

/**
 * IP của client dạng địa chỉ trần. `clientIp(req, 128)` chuẩn hóa như throttler (IPv4-mapped IPv6
 * thành IPv4) nhưng thêm hậu tố `/128` cho IPv6, nên bỏ hậu tố đó đi.
 */
function auditIp(req: AuditRequest): string {
  const ip = clientIp(req, AUDIT_IPV6_PREFIX);
  return ip.endsWith(IPV6_PREFIX_SUFFIX) ? ip.slice(0, -IPV6_PREFIX_SUFFIX.length) : ip;
}

/**
 * Khóa bị che ở mọi độ sâu (object lồng nhau, phần tử mảng), so đúng tên khóa. `pass` phủ cả
 * `smtp.pass` lẫn nhóm `smtp` lưu phẳng. Khóa khác có chữ "password" (như `mustChangePassword`)
 * không bị che.
 */
export const SENSITIVE_KEYS: ReadonlySet<string> = new Set([
  'password',
  'passwordHash',
  'newPassword',
  'currentPassword',
  'tempPassword',
  'token',
  'tokenHash',
  'accessToken',
  'refreshToken',
  'sessionToken',
  'pass',
  'privateKey',
]);

/** Một lần ghi nhật ký. `action` và `entityType` chỉ nhận hằng số trong `audit-actions.ts`. */
export interface AuditEntry {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  /** Khách liên quan, để lọc nhật ký theo khách (Story 2.5). */
  customerId?: string | null;
  /** Dữ liệu trước / sau thao tác. Bỏ qua (hoặc null) thì cột là NULL. */
  before?: unknown;
  after?: unknown;
}

/** Phần của request mà nhật ký đọc: người đăng nhập, IP, user agent. */
export type AuditRequest = Pick<AdminRequest, 'user' | 'ips' | 'ip' | 'headers'>;

type JsonOut = Prisma.InputJsonValue | null;

function setOwn(target: Record<string, JsonOut>, key: string, value: JsonOut): void {
  // defineProperty thay cho phép gán: khóa `__proto__` (JSON.parse tạo được) vẫn là dữ liệu.
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function hasToJson(value: object): value is { toJSON: () => unknown } {
  return typeof (value as { toJSON?: unknown }).toJSON === 'function';
}

/**
 * Chuẩn hóa về JSON như `JSON.stringify` (bỏ `undefined`, hàm, symbol trong object; thành null
 * trong mảng; NaN / Infinity thành null), thêm: Date thành ISO, BigInt và Decimal thành chuỗi,
 * object có `toJSON` (Luxon `DateTime`, …) dùng kết quả của nó. Che giá trị của khóa nhạy cảm.
 * Luôn tạo object mới, không sửa đầu vào.
 */
function normalize(value: unknown, ancestors: Set<object>): JsonOut | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value !== 'object') {
    // undefined, hàm, symbol
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Prisma.Decimal.isDecimal(value)) {
    return value.toString();
  }
  if (ancestors.has(value)) {
    return CIRCULAR;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item: unknown) => normalize(item, ancestors) ?? null);
    }
    if (hasToJson(value)) {
      return normalize(value.toJSON(), ancestors);
    }
    const result: Record<string, JsonOut> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) {
        continue;
      }
      const normalized = SENSITIVE_KEYS.has(key) ? REDACTED : normalize(item, ancestors);
      if (normalized !== undefined) {
        setOwn(result, key, normalized);
      }
    }
    return result;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Giá trị cho cột `before` / `after`: JSON đã chuẩn hóa và đã che khóa nhạy cảm. `undefined` khi
 * không có gì để lưu (đầu vào `undefined` hoặc null), Prisma bỏ qua trường và cột là NULL.
 */
export function toAuditJson(value: unknown): Prisma.InputJsonValue | undefined {
  return normalize(value, new Set()) ?? undefined;
}

/**
 * Dữ liệu một dòng `AuditLog`. Có request thì actor là `req.user` (null nếu chưa đăng nhập), IP
 * là địa chỉ đầy đủ của client, user agent tối đa 512 ký tự. Không có request (CLI, tác vụ nền)
 * thì actor, IP, user agent đều null. `AuditService` và CLI cùng dùng hàm này, nên phần che khóa
 * chỉ nằm ở một chỗ.
 */
export function buildAuditLogData(
  entry: AuditEntry,
  req: AuditRequest | null,
): Prisma.AuditLogCreateInput {
  const before = toAuditJson(entry.before);
  const after = toAuditJson(entry.after);
  const userAgent = req?.headers['user-agent'];
  return {
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    customerId: entry.customerId ?? null,
    ...(before !== undefined && { before }),
    ...(after !== undefined && { after }),
    actorId: req?.user?.id ?? null,
    actorRole: req?.user?.role ?? null,
    ip: req ? auditIp(req) : null,
    userAgent: userAgent?.slice(0, AUDIT_USER_AGENT_MAX_LENGTH) ?? null,
  };
}
