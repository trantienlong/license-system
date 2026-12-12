import { verifySignature } from './crypto.ts';
import { base64Decode, base64UrlDecode, utf8Decode, utf8Encode } from './encoding.ts';
import type {
  LicenseAnnouncement,
  LicenseEnvelope,
  LicensePayloadV1,
  LicenseStatus,
  LicenseUpdateInfo,
} from './types.ts';

/** Phiên bản định dạng payload mà thư viện đọc được. Khác thì coi như không xác minh được. */
export const LICENSE_PAYLOAD_VERSION = 1;

/** `status` hợp lệ của check / heartbeat / login thành công (architecture 8.1). */
export const CHECK_STATUSES = [
  'ACTIVE',
  'TRIAL',
  'EXPIRED',
  'PENDING_PAYMENT',
  'LOCKED',
  'DELETED',
  'UPDATE_REQUIRED',
] as const satisfies readonly LicenseStatus[];

/** Độ dài khóa công khai và chữ ký Ed25519 (byte). */
const PUBLIC_KEY_BYTES = 32;
const SIGNATURE_BYTES = 64;

/** Thời gian ISO-8601 UTC như `toISOString()` (mili giây tùy chọn, như ví dụ 8.1). */
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export interface VerifyEnvelopeOptions {
  /** `{ kid: base64 chuẩn của 32 byte }` nhúng trong app. */
  publicKeys: Readonly<Record<string, string>>;
  /** Dấu vân tay của máy này (hex 64 ký tự). */
  fingerprint: string;
  /** `nonce` của request vừa gửi; `null` khi xác minh envelope đã lưu (offline, 8.3). */
  expectedNonce: string | null;
  /** Tập `status` chấp nhận của endpoint. */
  allowedStatuses: readonly LicenseStatus[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/** Chuỗi thời gian ISO UTC đọc được. */
export function isIsoTime(value: unknown): value is string {
  return (
    typeof value === 'string' && ISO_UTC_PATTERN.test(value) && Number.isFinite(Date.parse(value))
  );
}

function isIsoTimeOrNull(value: unknown): value is string | null {
  return value === null || isIsoTime(value);
}

function isUpdateInfo(value: unknown): value is LicenseUpdateInfo {
  return (
    isRecord(value) &&
    typeof value.required === 'boolean' &&
    typeof value.available === 'boolean' &&
    isStringOrNull(value.latest) &&
    isStringOrNull(value.min) &&
    isStringOrNull(value.url) &&
    isStringOrNull(value.notes)
  );
}

function isAnnouncement(value: unknown): value is LicenseAnnouncement {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    (value.level === 'INFO' || value.level === 'WARNING')
  );
}

/** Kiểm kiểu từng trường của payload v1 mà thư viện dùng. */
function isPayloadV1(value: unknown): value is LicensePayloadV1 {
  return (
    isRecord(value) &&
    value.v === LICENSE_PAYLOAD_VERSION &&
    typeof value.status === 'string' &&
    isStringOrNull(value.reason) &&
    typeof value.customerId === 'string' &&
    typeof value.customerCode === 'string' &&
    isStringOrNull(value.deviceId) &&
    typeof value.fingerprint === 'string' &&
    isStringOrNull(value.sessionId) &&
    isIsoTimeOrNull(value.expiresAt) &&
    (value.daysLeft === null || Number.isInteger(value.daysLeft)) &&
    typeof value.warn === 'boolean' &&
    isIsoTime(value.serverTime) &&
    isIsoTimeOrNull(value.offlineValidUntil) &&
    Number.isInteger(value.heartbeatSec) &&
    (value.heartbeatSec as number) > 0 &&
    typeof value.nonce === 'string' &&
    isUpdateInfo(value.update) &&
    Array.isArray(value.announcements) &&
    value.announcements.every(isAnnouncement)
  );
}

/** `{ kid, license, sig }` đều là chuỗi. */
export function isEnvelopeShape(value: unknown): value is LicenseEnvelope {
  return (
    isRecord(value) &&
    typeof value.kid === 'string' &&
    typeof value.license === 'string' &&
    typeof value.sig === 'string'
  );
}

/**
 * Xác minh envelope theo architecture 8.3 `verify()`: trả payload khi mọi bước đều qua, ngược lại
 * `null` (không ném). Thứ tự: hình dạng envelope → `kid` là khóa riêng của `publicKeys` → khóa
 * công khai base64 chuẩn 32 byte → `sig` base64url 64 byte → chữ ký Ed25519 nghiêm ngặt trên
 * `utf8(license)` → payload JSON v1 đúng kiểu → `nonce` (bỏ qua khi `expectedNonce` null) →
 * `fingerprint` → `status` thuộc `allowedStatuses`. Chưa xác minh thì không tin trường nào.
 */
export function verifyEnvelope(
  envelope: unknown,
  options: VerifyEnvelopeOptions,
): LicensePayloadV1 | null {
  if (!isEnvelopeShape(envelope)) {
    return null;
  }
  const { publicKeys } = options;
  if (!Object.hasOwn(publicKeys, envelope.kid)) {
    return null;
  }
  const encodedKey: unknown = publicKeys[envelope.kid];
  if (typeof encodedKey !== 'string') {
    return null;
  }
  const publicKey = base64Decode(encodedKey);
  if (publicKey === null || publicKey.length !== PUBLIC_KEY_BYTES) {
    return null;
  }
  const signature = base64UrlDecode(envelope.sig);
  if (signature === null || signature.length !== SIGNATURE_BYTES) {
    return null;
  }
  if (!verifySignature(signature, utf8Encode(envelope.license), publicKey)) {
    return null;
  }

  const licenseBytes = base64UrlDecode(envelope.license);
  const json = licenseBytes === null ? null : utf8Decode(licenseBytes);
  if (json === null) {
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isPayloadV1(payload)) {
    return null;
  }
  if (options.expectedNonce !== null && payload.nonce !== options.expectedNonce) {
    return null;
  }
  if (payload.fingerprint !== options.fingerprint) {
    return null;
  }
  if (!options.allowedStatuses.includes(payload.status)) {
    return null;
  }
  return payload;
}
