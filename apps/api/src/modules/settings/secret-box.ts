import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Mã hóa bí mật lưu trong bảng `Setting` (mật khẩu SMTP) bằng AES-256-GCM với `SETTINGS_ENC_KEY`
 * (architecture mục 5). Dạng lưu: `iv:tag:ciphertext`, mỗi phần base64; IV 12 byte ngẫu nhiên mỗi
 * lần mã hóa, tag 16 byte.
 */

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function assertKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) {
    throw new Error(`Khóa mã hóa phải dài ${KEY_BYTES} byte`);
  }
}

function decodePart(part: string): Buffer {
  if (!BASE64_PATTERN.test(part)) {
    throw new Error('Chuỗi mã hóa sai định dạng');
  }
  return Buffer.from(part, 'base64');
}

export function encryptSecret(plain: string, key: Buffer): string {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64')).join(':');
}

/** Giải mã chuỗi của `encryptSecret`. Sai định dạng, sai khóa hoặc bị sửa thì ném lỗi. */
export function decryptSecret(stored: string, key: Buffer): string {
  assertKey(key);
  const parts = stored.split(':');
  if (parts.length !== 3) {
    throw new Error('Chuỗi mã hóa sai định dạng');
  }
  const [iv, tag, ciphertext] = parts.map(decodePart) as [Buffer, Buffer, Buffer];
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Chuỗi mã hóa sai định dạng');
  }
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
