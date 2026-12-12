import { z } from 'zod';

const DIGITS = /^\d+$/;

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
