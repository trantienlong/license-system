import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Ảnh PNG RGBA thật `size` × `size` (pdfkit đọc được). */
export function rgbaPng(size = 8): Buffer {
  const image = new PNG({ width: size, height: size });
  image.data.fill(200);
  return PNG.sync.write(image);
}

/**
 * PNG RGBA có cấu trúc chunk nguyên vẹn (qua được `detectImageType`) nhưng mọi byte dữ liệu của chunk
 * IDAT là `0xff` và CRC để sai: `PNG.sync.read` từ chối ngay ở bước kiểm CRC.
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

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** PNG dựng tay, CRC mọi chunk đúng; `idat` là luồng zlib đã nén. */
function pngFile(
  width: number,
  height: number,
  {
    colorType,
    bitDepth = 8,
    interlace = 0,
  }: { colorType: number; bitDepth?: number; interlace?: number },
  idat: Buffer,
): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[12] = interlace;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Dữ liệu chưa nén của ảnh RGBA `size` × `size` không interlace, mọi byte 200, bộ lọc 0. */
function rgbaRows(size: number): Buffer {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 4, 200)]);
  return Buffer.concat(Array.from({ length: size }, () => row));
}

/**
 * PNG RGBA mà `PNG.sync.read` (pngjs 7) vẫn nhận nhưng png-js trong pdfkit giải nén bất đồng bộ rồi
 * ném lỗi trong callback của zlib, làm sập cả tiến trình nếu ảnh tới tay pdfkit. CRC mọi chunk đúng.
 */
export const crashingPngs = {
  /** Luồng zlib của IDAT thiếu 4 byte Adler-32 cuối. */
  'IDAT without the Adler-32 trailer': (): Buffer => {
    const zlib = deflateSync(rgbaRows(8));
    return pngFile(8, 8, { colorType: 6 }, zlib.subarray(0, -4));
  },
  /** Dữ liệu deflate hỏng (pngjs 7 trên Node 24 bỏ qua lỗi zlib). */
  'corrupt deflate data with valid CRCs': (): Buffer => {
    const zlib = Buffer.from(deflateSync(rgbaRows(64)));
    zlib.fill(0xff, 2, zlib.length - 4);
    return pngFile(64, 64, { colorType: 6 }, zlib);
  },
};

/**
 * PNG RGBA 4 × 1 interlace (Adam7) hợp lệ, mọi byte 200. png-js đọc sai các lượt rộng 0 điểm ảnh và
 * ném `Invalid filter algorithm` trong callback, nên pdfkit không được nhận nguyên ảnh này.
 */
export function tinyInterlacedPng(): Buffer {
  // Lượt có điểm ảnh của ảnh 4 × 1: lượt 1 (x 0), lượt 4 (x 2), lượt 6 (x 1, 3).
  const pass = (pixels: number) => Buffer.concat([Buffer.from([0]), Buffer.alloc(pixels * 4, 200)]);
  return pngFile(
    4,
    1,
    { colorType: 6, interlace: 1 },
    deflateSync(Buffer.concat([pass(1), pass(1), pass(2)])),
  );
}

/** PNG xám 1 bit `width` × `height` toàn màu đen: file rất nhỏ nhưng kích thước ảnh lớn. */
export function blackBitmapPng(width: number, height: number): Buffer {
  const row = Buffer.alloc(Math.ceil(width / 8) + 1);
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  return pngFile(width, height, { colorType: 0, bitDepth: 1 }, deflateSync(rows, { level: 9 }));
}

/** Đọc kiểu màu, interlace và kích thước từ IHDR của một PNG. */
export function pngHeader(png: Buffer): {
  width: number;
  height: number;
  colorType: number;
  interlace: number;
} {
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    colorType: png[25],
    interlace: png[28],
  };
}
