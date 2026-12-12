/** Loại ảnh nhận diện được theo magic bytes. */
export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
/** WebP: container RIFF (byte 0–3) có dạng `WEBP` (byte 8–11); byte 4–7 là kích thước. */
const RIFF_SIGNATURE = Buffer.from('RIFF', 'latin1');
const WEBP_FORM = Buffer.from('WEBP', 'latin1');
const WEBP_FORM_OFFSET = 8;

function hasAt(data: Uint8Array, signature: Buffer, offset = 0): boolean {
  return (
    data.length >= offset + signature.length &&
    signature.equals(data.subarray(offset, offset + signature.length))
  );
}

/**
 * Loại ảnh theo magic bytes ở đầu file: PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`), WebP
 * (`RIFF` ở byte 0–3 và `WEBP` ở byte 8–11). Loại khác (kể cả GIF) trả null. Không dựa vào
 * `Content-Type` hay đuôi file người dùng gửi. Nơi gọi tự giới hạn loại nhận được (logo chỉ nhận
 * PNG, JPEG).
 */
export function detectImageType(data: Uint8Array): ImageType | null {
  if (hasAt(data, PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (hasAt(data, JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  if (hasAt(data, RIFF_SIGNATURE) && hasAt(data, WEBP_FORM, WEBP_FORM_OFFSET)) {
    return 'image/webp';
  }
  return null;
}
