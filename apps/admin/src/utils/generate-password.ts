/** Bảng chữ của mật khẩu sinh ngẫu nhiên: bỏ các ký tự dễ nhầm (I, O, l, o, 0, 1). */
export const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const GENERATED_PASSWORD_LENGTH = 12;

/**
 * Byte ngẫu nhiên nhỏ hơn mốc này mới được dùng: mốc là bội lớn nhất của độ dài bảng chữ trong
 * 0–255, để mọi ký tự có cùng xác suất (bỏ byte dư thay vì lấy modulo lệch).
 */
const BYTE_LIMIT = 256 - (256 % PASSWORD_ALPHABET.length);

/** Mật khẩu 12 ký tự cho khách, sinh bằng `crypto.getRandomValues` (không dùng `Math.random`). */
export function generatePassword(length = GENERATED_PASSWORD_LENGTH): string {
  let result = '';
  const bytes = new Uint8Array(length * 2);
  while (result.length < length) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < BYTE_LIMIT && result.length < length) {
        result += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
      }
    }
  }
  return result;
}
