/**
 * UUID dạng chữ (mọi phiên bản), không phân biệt hoa thường. Một nguồn cho mọi chỗ chặn id sai
 * dạng: cột `@db.Uuid` nhận chuỗi khác dạng này thì Prisma lỗi (500), không phải 404.
 */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * id ở dạng chữ thường như trong DB và trong token nếu `raw` là UUID; ngược lại null. Gọi trước
 * khi chạm DB để id sai dạng trả 404.
 */
export function parseUuid(raw: string): string | null {
  return UUID_PATTERN.test(raw) ? raw.toLowerCase() : null;
}
