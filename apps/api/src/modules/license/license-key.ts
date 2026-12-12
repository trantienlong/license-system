import { type KeyObject, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { EnvValidationError } from '../../config/env';

/** Khóa ký license đang dùng: khóa bí mật (chỉ ở bộ nhớ) và khóa công khai phần mềm nhúng. */
export interface LicenseSigningKey {
  kid: string;
  privateKey: KeyObject;
  /** Base64 chuẩn của 32 byte khóa công khai thô (44 ký tự), architecture 8.2, 8.3. */
  publicKey: string;
}

const KEY_VARIABLE = 'LICENSE_PRIVATE_KEY_PATH';
const GENERATE_KEYS_COMMAND = 'pnpm --filter api cli generate-keys';

/** Lỗi khóa lúc khởi động: một dòng `- LICENSE_PRIVATE_KEY_PATH: …`, không bao giờ chứa nội dung file. */
function keyError(message: string): EnvValidationError {
  return new EnvValidationError([{ variable: KEY_VARIABLE, message }]);
}

function notEd25519(path: string): string {
  return `file ${path} không phải khóa bí mật Ed25519 dạng PEM`;
}

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT';
}

/**
 * Khóa công khai Ed25519 dạng phần mềm nhúng: base64 chuẩn của 32 byte thô (JWK `x`), không phải
 * PEM. Nhận khóa bí mật (tính khóa công khai từ nó) hoặc khóa công khai.
 */
export function rawPublicKeyBase64(key: KeyObject): string {
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('Khóa không phải Ed25519');
  }
  const publicKey = key.type === 'public' ? key : createPublicKey(key);
  const { x } = publicKey.export({ format: 'jwk' });
  if (x === undefined) {
    throw new TypeError('Khóa Ed25519 thiếu thành phần x');
  }
  return Buffer.from(x, 'base64url').toString('base64');
}

/**
 * Đọc và kiểm tra file khóa bí mật Ed25519 (PEM PKCS#8). Gọi ở `main()` trước khi tạo Nest (thiếu
 * file hay sai loại khóa thì api dừng) và ở `LicenseSignerModule` khi dựng app. Sai thì ném
 * `EnvValidationError` nêu biến và đường dẫn, không nêu nội dung file.
 */
export function loadLicenseSigningKey(path: string, kid: string): LicenseSigningKey {
  let pem: Buffer;
  try {
    pem = readFileSync(path);
  } catch (err) {
    throw keyError(
      isEnoent(err)
        ? `không có file khóa ở ${path}. Sinh khóa: ${GENERATE_KEYS_COMMAND}`
        : `không đọc được file khóa ở ${path}`,
    );
  }

  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(pem);
  } catch {
    throw keyError(notEd25519(path));
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw keyError(notEd25519(path));
  }
  return { kid, privateKey, publicKey: rawPublicKeyBase64(privateKey) };
}
