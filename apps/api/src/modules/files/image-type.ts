import type { LogoContentType } from '@license-system/shared';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

function startsWith(data: Uint8Array, signature: Buffer): boolean {
  return data.length >= signature.length && signature.equals(data.subarray(0, signature.length));
}

/**
 * Loại ảnh theo magic bytes ở đầu file: PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`).
 * Loại khác (kể cả GIF, WebP) trả null. Không dựa vào `Content-Type` hay đuôi file người dùng gửi.
 */
export function detectImageType(data: Uint8Array): LogoContentType | null {
  if (startsWith(data, PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (startsWith(data, JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  return null;
}
