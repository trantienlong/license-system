import { z } from 'zod';

const DIGITS = /^\d+$/;

/**
 * Giới hạn chung của mọi upload multipart (Story 7.2), để một request không ngốn bộ nhớ: tối đa 30
 * trường chữ, mỗi trường 100 KB, 32 phần, đúng một file. Vượt `files` / `fields` / `parts` /
 * `fieldSize` thì multer báo lỗi, Nest đổi thành 400; file vượt `fileSize` thì 413.
 */
export const MULTIPART_LIMITS = Object.freeze({
  fields: 30,
  fieldSize: 100 * 1024,
  parts: 32,
  files: 1,
});

/** `limits` của `FileInterceptor`: giới hạn chung cộng dung lượng tối đa của file (byte). */
export function uploadLimits(fileSize: number) {
  return { ...MULTIPART_LIMITS, fileSize };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Bản sao của `obj` với chuỗi chữ số ở `keys` (đường dẫn) đổi thành số. Không sửa `obj`. */
function convertPath(
  obj: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const [head, ...rest] = keys;
  if (head === undefined || !Object.hasOwn(obj, head)) {
    return obj;
  }
  const value = obj[head];
  if (rest.length === 0) {
    return typeof value === 'string' && DIGITS.test(value)
      ? { ...obj, [head]: Number(value) }
      : obj;
  }
  return isRecord(value) ? { ...obj, [head]: convertPath(value, rest) } : obj;
}

/**
 * Schema body nhận cả JSON lẫn multipart (Story 2.9, ảnh biên lai): multipart chỉ có chuỗi (object
 * lồng dạng `payment[amountReceived]` do multer dựng), nên trước khi kiểm tra bằng `schema`, giá trị
 * ở các đường dẫn số nguyên `intPaths` (nối bằng dấu chấm, ví dụ `payment.amountReceived`) là chuỗi
 * toàn chữ số thì đổi thành số. Chuỗi khác (`-1`, `1.5`, `abc`, rỗng) giữ nguyên để `schema` báo lỗi
 * đúng trường. Body vắng (`undefined`, `null`) được coi như `{}`. Không sửa object của request.
 * Body JSON gửi chuỗi chữ số ở các đường dẫn đó cũng được nhận.
 */
export function multipartBody<T extends z.ZodType>(schema: T, intPaths: readonly string[]) {
  return z.preprocess((body: unknown) => {
    const value = body ?? {};
    if (!isRecord(value)) {
      return value;
    }
    return intPaths.reduce<Record<string, unknown>>(
      (acc, path) => convertPath(acc, path.split('.')),
      { ...value },
    );
  }, schema);
}
