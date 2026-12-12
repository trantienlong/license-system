import { PNG } from 'pngjs';

/** Ảnh PNG RGBA thật `size` × `size` (pdfkit đọc được). */
export function rgbaPng(size = 8): Buffer {
  const image = new PNG({ width: size, height: size });
  image.data.fill(200);
  return PNG.sync.write(image);
}

/**
 * PNG RGBA có cấu trúc chunk nguyên vẹn (qua được `detectImageType`) nhưng mọi byte dữ liệu của chunk
 * IDAT là `0xff` (CRC để sai). pdfkit giải nén loại ảnh này bất đồng bộ và ném lỗi trong callback của
 * zlib, làm sập tiến trình; `PNG.sync.read` từ chối nó.
 */
export function corruptIdatPng(size = 8): Buffer {
  const png = rgbaPng(size);
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    if (png.toString('latin1', offset + 4, offset + 8) === 'IDAT') {
      png.fill(0xff, offset + 8, offset + 8 + length);
    }
    offset += 12 + length;
  }
  return png;
}
