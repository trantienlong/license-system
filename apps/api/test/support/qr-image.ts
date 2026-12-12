import jsQR from 'jsqr';
import { PNG } from 'pngjs';

/** Ảnh QR đã giải mã: kích thước ảnh và chuỗi đọc được (null khi không đọc được mã nào). */
export interface DecodedQr {
  width: number;
  height: number;
  text: string | null;
}

/**
 * Đọc ảnh PNG rồi giải mã QR trong đó (`pngjs` + `jsqr`, devDependency chỉ dùng trong test), để
 * so chuỗi của ảnh với `VietQrService.buildPayload`.
 */
export function decodeQrPng(png: Buffer): DecodedQr {
  const image = PNG.sync.read(png);
  const code = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
  return { width: image.width, height: image.height, text: code?.data ?? null };
}
