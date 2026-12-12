import { type KeyObject, createPublicKey, verify } from 'node:crypto';
import type { SignedEnvelope } from '../../src/modules/license/license-signer';

/**
 * Khóa công khai Ed25519 từ base64 chuẩn của 32 byte thô (chuỗi phần mềm nhúng, architecture 8.2,
 * 8.3), qua JWK `{ kty: 'OKP', crv: 'Ed25519', x }`.
 */
export function publicKeyFromRaw(raw: string): KeyObject {
  const x = Buffer.from(raw, 'base64').toString('base64url');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
}

/**
 * Xác minh envelope như phần mềm (architecture 8.3): chọn khóa theo `kid` trong `publicKeys`
 * (`{ k1: '<base64 32 byte>', k2: … }`; `kid` lạ thì false), chữ ký trên các byte UTF-8 của
 * chuỗi `license`. Dùng cho e2e Story 3.1, 3.2, 3.3.
 */
export function verifyEnvelope(
  envelope: SignedEnvelope,
  publicKeys: Readonly<Record<string, string>>,
): boolean {
  if (!Object.hasOwn(publicKeys, envelope.kid)) {
    return false;
  }
  return verify(
    null,
    Buffer.from(envelope.license, 'utf8'),
    publicKeyFromRaw(publicKeys[envelope.kid]!),
    Buffer.from(envelope.sig, 'base64url'),
  );
}

/** Payload JSON của envelope (giải base64url của `license`). Không xác minh chữ ký. */
export function decodeLicense<T = Record<string, unknown>>(
  envelope: Pick<SignedEnvelope, 'license'>,
): T {
  return JSON.parse(Buffer.from(envelope.license, 'base64url').toString('utf8')) as T;
}
