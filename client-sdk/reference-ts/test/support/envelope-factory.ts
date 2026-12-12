import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type {
  LicenseAnnouncement,
  LicenseEnvelope,
  LicensePayloadV1,
  LicenseUpdateInfo,
} from '../../src/types.ts';

/**
 * Dựng và ký envelope giống api (`apps/api/src/modules/license/license-signer.ts`): khóa Ed25519
 * của `node:crypto` (OpenSSL), `license = base64url(JSON)`, `sig = base64url(Ed25519(utf8(license)))`.
 * Dùng chung cho test (khóa `k1`, `k2` sinh trong bộ nhớ mỗi lần chạy) và script sinh vector. Khóa
 * bí mật chỉ nằm trong closure của `SigningKey`, không bao giờ được xuất ra.
 */

/**
 * Thứ tự khóa của payload v1 (architecture 8.1), bằng đúng `LICENSE_PAYLOAD_KEYS` của
 * `packages/shared` (khẳng định bằng kiểu ở `test/api-compat.types.ts`).
 */
export const PAYLOAD_KEYS = [
  'v',
  'status',
  'reason',
  'customerId',
  'customerCode',
  'deviceId',
  'fingerprint',
  'sessionId',
  'expiresAt',
  'daysLeft',
  'warn',
  'serverTime',
  'offlineValidUntil',
  'heartbeatSec',
  'nonce',
  'update',
  'announcements',
] as const satisfies readonly (keyof LicensePayloadV1)[];

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Khối `update` khi chưa cấu hình phiên bản (Story 3.4). */
export const NO_UPDATE: LicenseUpdateInfo = {
  required: false,
  available: false,
  latest: null,
  min: null,
  url: null,
  notes: null,
};

export interface SigningKey {
  readonly kid: string;
  /** Base64 chuẩn của 32 byte khóa công khai thô (dạng app nhúng, 8.2). */
  readonly publicKey: string;
  sign(message: Uint8Array): Uint8Array;
}

/** Cặp khóa Ed25519 mới trong bộ nhớ. */
export function createSigningKey(kid: string): SigningKey {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const { x } = publicKey.export({ format: 'jwk' });
  if (x === undefined) {
    throw new Error('Khóa Ed25519 thiếu thành phần x');
  }
  return {
    kid,
    publicKey: Buffer.from(x, 'base64url').toString('base64'),
    sign: (message) => new Uint8Array(sign(null, message, privateKey)),
  };
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Dấu vân tay tính độc lập với thư viện (`node:crypto`): `sha256(appSalt + rawId)` hex. */
export function fingerprintFor(appSalt: string, rawId: string): string {
  return createHash('sha256')
    .update(appSalt + rawId, 'utf8')
    .digest('hex');
}

/** Trường bắt buộc khi dựng payload; còn lại có giá trị mặc định hợp lý. */
export type PayloadFields = Partial<LicensePayloadV1> &
  Pick<LicensePayloadV1, 'status' | 'nonce' | 'fingerprint' | 'serverTime'>;

const USABLE = new Set(['ACTIVE', 'TRIAL']);

/**
 * Payload v1 đúng thứ tự `PAYLOAD_KEYS`. Mặc định: hạn sau 30 ngày, `daysLeft` 30, `heartbeatSec`
 * 300, `offlineValidUntil = min(serverTime + 24 giờ, expiresAt)` khi `ACTIVE` / `TRIAL` (null với
 * trạng thái khác), `reason` null, không cập nhật, không thông báo.
 */
export function buildPayload(fields: PayloadFields): LicensePayloadV1 {
  const serverTimeMs = Date.parse(fields.serverTime);
  const expiresAt =
    fields.expiresAt === undefined ? iso(serverTimeMs + 30 * DAY_MS) : fields.expiresAt;
  const offlineValidUntil =
    fields.offlineValidUntil !== undefined
      ? fields.offlineValidUntil
      : USABLE.has(fields.status) && expiresAt !== null
        ? iso(Math.min(serverTimeMs + DAY_MS, Date.parse(expiresAt)))
        : null;
  const merged: LicensePayloadV1 = {
    v: 1,
    reason: null,
    customerId: '6f1c2d3e-0000-4000-8000-000000000123',
    customerCode: 'KH000123',
    deviceId: 'a3b9c8d7-0000-4000-8000-000000000456',
    sessionId: 'c0de0000-0000-4000-8000-000000000789',
    daysLeft: 30,
    warn: false,
    heartbeatSec: 300,
    update: NO_UPDATE,
    announcements: [] as LicenseAnnouncement[],
    ...fields,
    expiresAt,
    offlineValidUntil,
  };
  const ordered: Record<string, unknown> = {};
  for (const key of PAYLOAD_KEYS) {
    ordered[key] = merged[key];
  }
  return ordered as unknown as LicensePayloadV1;
}

/** Ký một payload bất kỳ (cả payload sai định dạng, ví dụ `v: 2`) như api. */
export function signPayload(key: SigningKey, payload: unknown, kid = key.kid): LicenseEnvelope {
  const license = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = Buffer.from(key.sign(new Uint8Array(Buffer.from(license, 'utf8')))).toString(
    'base64url',
  );
  return { kid, license, sig };
}

/** Đổi một ký tự ở giữa chuỗi base64url (một byte của dữ liệu đã giải mã đổi theo). */
export function flipChar(text: string): string {
  const index = Math.floor(text.length / 2);
  const replacement = text[index] === 'A' ? 'B' : 'A';
  return `${text.slice(0, index)}${replacement}${text.slice(index + 1)}`;
}

/** Envelope có 1 byte của `license` bị sửa (chữ ký không còn khớp). */
export function tamperLicense(envelope: LicenseEnvelope): LicenseEnvelope {
  return { ...envelope, license: flipChar(envelope.license) };
}

/** Envelope có `sig` là chữ ký hợp lệ của một chuỗi `license` khác. */
export function wrongSignature(key: SigningKey, envelope: LicenseEnvelope): LicenseEnvelope {
  const other = signPayload(key, { other: envelope.license });
  return { ...envelope, sig: other.sig };
}
