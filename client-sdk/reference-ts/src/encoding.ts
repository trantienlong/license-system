/**
 * Mã hóa base64, base64url, UTF-8 chỉ bằng API chuẩn web (`atob`, `btoa`, `TextEncoder`,
 * `TextDecoder`), không `Buffer`, để lõi chạy được cả ngoài Node (webview, Story 4.2).
 *
 * Giải mã nghiêm ngặt: chuỗi phải đúng bảng chữ, đúng độ dài và là dạng chuẩn tắc (mã hóa lại ra
 * đúng chuỗi ban đầu, tức các bit thừa ở ký tự cuối bằng 0). Sai thì trả `null`, không ném.
 */

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Byte UTF-8 của một chuỗi. */
export function utf8Encode(text: string): Uint8Array {
  return utf8Encoder.encode(text);
}

/** Chuỗi từ byte UTF-8; byte không hợp lệ thì trả `null`. */
export function utf8Decode(bytes: Uint8Array): string | null {
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return null;
  }
}

function toBinaryString(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return binary;
}

function fromBinaryString(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Base64 chuẩn có padding `=`. */
export function base64Encode(bytes: Uint8Array): string {
  return btoa(toBinaryString(bytes));
}

/** Base64url không padding (RFC 4648 mục 5). */
export function base64UrlEncode(bytes: Uint8Array): string {
  return base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Giải mã base64 chuẩn có padding, nghiêm ngặt; sai thì `null`. */
export function base64Decode(text: string): Uint8Array | null {
  if (!BASE64_PATTERN.test(text)) {
    return null;
  }
  let bytes: Uint8Array;
  try {
    bytes = fromBinaryString(atob(text));
  } catch {
    return null;
  }
  return base64Encode(bytes) === text ? bytes : null;
}

/** Giải mã base64url không padding, nghiêm ngặt; sai thì `null`. */
export function base64UrlDecode(text: string): Uint8Array | null {
  if (!BASE64URL_PATTERN.test(text) || text.length % 4 === 1) {
    return null;
  }
  const standard = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4);
  let bytes: Uint8Array;
  try {
    bytes = fromBinaryString(atob(padded));
  } catch {
    return null;
  }
  return base64UrlEncode(bytes) === text ? bytes : null;
}

/** Hex chữ thường. */
export function hexEncode(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}
