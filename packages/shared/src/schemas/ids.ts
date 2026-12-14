import { z } from 'zod';

/**
 * Id của bản ghi trong path (`/:id`) và mốc năm nhỏ nhất của ngày / thời điểm (Story 7.2). Chỉ
 * import `zod`: các file schema khác import file này, không có import vòng.
 */

/**
 * UUID dạng chữ (mọi phiên bản), không phân biệt hoa thường. Một nguồn cho mọi chỗ chặn id sai
 * dạng: cột `@db.Uuid` nhận chuỗi khác dạng này thì Prisma lỗi (500), không phải 404.
 */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Id ở path của mọi route `/:id` (khách, đơn, nhân viên, gói, …): UUID, đổi về chữ thường như
 * trong DB. API kiểm bằng schema này trước khi chạm DB; sai dạng thì 404 `NOT_FOUND` như id không
 * tồn tại (`parseUuid` của api), không phải 400.
 */
export const entityIdSchema = z.string().regex(UUID_PATTERN).toLowerCase();

/**
 * Năm nhỏ nhất của ngày (`YYYY-MM-DD`) và mốc thời gian ISO 8601 nhận được. Năm 0000 / 0001 làm
 * adapter-pg sinh năm âm và PostgreSQL báo lỗi (500), nên schema từ chối (400).
 */
export const MIN_YEAR = 1000;

/**
 * Mốc ISO 8601 có múi giờ (`Z` hoặc `+07:00`), năm từ `MIN_YEAR`. Thiếu múi giờ, sai dạng hay năm
 * nhỏ hơn đều báo `message`.
 */
export function isoInstant(message: string) {
  // `abort`: sai dạng thì dừng, không báo thêm lỗi năm (một thông điệp mỗi trường).
  return z.iso
    .datetime({ offset: true, error: message, abort: true })
    .refine((value) => Number(value.slice(0, 4)) >= MIN_YEAR, { error: message });
}
