/**
 * `@license-system/client-reference`: client tham chiếu của giao thức license (architecture 8,
 * `client-sdk/PROTOCOL.md`). Lõi chỉ dùng API chuẩn web; `FileStore` (Node) ở
 * `@license-system/client-reference/file-store`.
 */
export {
  CLIENT_HEADER,
  CLOCK_TOLERANCE_MS,
  DEFAULT_HEARTBEAT_SEC,
  DEFAULT_REQUEST_TIMEOUT_MS,
  LicenseClient,
  OFFLINE_RETRY_MS,
} from './license-client.ts';
export { MemoryStore, STORE_KEY, type SecureStore } from './store.ts';
export {
  CLIENT_ERROR_CODE,
  CLIENT_ERROR_MESSAGE,
  LicenseClientError,
  type LicenseClientErrorInit,
} from './errors.ts';
export {
  CHECK_STATUSES,
  LICENSE_PAYLOAD_VERSION,
  verifyEnvelope,
  type VerifyEnvelopeOptions,
} from './envelope.ts';
export { NONCE_BYTES, fingerprintOf, randomNonce } from './crypto.ts';
export {
  base64Decode,
  base64Encode,
  base64UrlDecode,
  base64UrlEncode,
  utf8Decode,
  utf8Encode,
} from './encoding.ts';
export type * from './types.ts';
