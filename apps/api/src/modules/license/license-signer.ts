import { type KeyObject, sign } from 'node:crypto';
import type { LicenseEnvelope, LicensePublicKey } from '@license-system/shared';
import type { LicenseSigningKey } from './license-key';

/**
 * Envelope license đã ký (architecture 8.1): `license` là base64url của JSON payload, `sig` là
 * base64url (không padding) của chữ ký Ed25519 64 byte trên các byte UTF-8 của chuỗi `license`.
 * Cùng kiểu với `LicenseEnvelope` của `packages/shared` (Story 3.3).
 */
export type SignedEnvelope = LicenseEnvelope;

/**
 * Ký envelope license bằng khóa hiện hành `LICENSE_ACTIVE_KID` (ADR-7, chỉ `node:crypto`). Khóa bí
 * mật nằm trong trường private, không có hàm nào trả nó ra.
 */
export class LicenseSigner {
  readonly #kid: string;
  readonly #privateKey: KeyObject;
  readonly #publicKey: string;

  constructor(key: LicenseSigningKey) {
    this.#kid = key.kid;
    this.#privateKey = key.privateKey;
    this.#publicKey = key.publicKey;
  }

  /** Ký `payload` (phải có phiên bản định dạng `v`), trả `{ kid, license, sig }` đúng thứ tự đó. */
  sign<T extends { v: number }>(payload: T): SignedEnvelope {
    const license = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = sign(null, Buffer.from(license, 'utf8'), this.#privateKey).toString('base64url');
    return { kid: this.#kid, license, sig };
  }

  /** Khóa công khai hiện hành cho trang Cấu hình (`GET /settings/public-key`). */
  publicKey(): LicensePublicKey {
    return { kid: this.#kid, publicKey: this.#publicKey };
  }
}
