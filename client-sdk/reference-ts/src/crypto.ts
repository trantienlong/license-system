import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { base64UrlEncode, hexEncode, utf8Encode } from './encoding.ts';

// `ed.verify` đồng bộ cần SHA-512 đồng bộ (@noble/ed25519 3.x). Gán một lần khi nạp module.
ed.hashes.sha512 = sha512;

/** Số byte ngẫu nhiên của `nonce` (base64url không padding: 22 ký tự). */
export const NONCE_BYTES = 16;

/** Nguồn byte ngẫu nhiên mặc định (`crypto.getRandomValues`, API chuẩn web). */
export function defaultRandomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

/** `nonce` mới cho mỗi request: base64url không padding của 16 byte ngẫu nhiên. */
export function randomNonce(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(NONCE_BYTES);
  if (!(bytes instanceof Uint8Array) || bytes.length !== NONCE_BYTES) {
    throw new TypeError(`randomBytes phải trả đúng ${NONCE_BYTES} byte`);
  }
  return base64UrlEncode(bytes);
}

/**
 * Dấu vân tay thiết bị (architecture 8.4): `sha256(utf8(appSalt + rawId))` dạng hex chữ thường 64
 * ký tự. `rawId` không bao giờ được gửi hay log.
 */
export function fingerprintOf(appSalt: string, rawId: string): string {
  return hexEncode(sha256(utf8Encode(appSalt + rawId)));
}

/**
 * Xác minh chữ ký Ed25519 nghiêm ngặt (RFC 8032, `zip215: false`, giống OpenSSL của api). Mọi
 * exception (độ dài sai, điểm không hợp lệ…) đều là thất bại.
 */
export function verifySignature(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  try {
    return ed.verify(signature, message, publicKey, { zip215: false }) === true;
  } catch {
    return false;
  }
}
