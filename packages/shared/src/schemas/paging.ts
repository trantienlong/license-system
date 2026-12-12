import { z } from 'zod';

/**
 * Phân trang và xuất file của mọi danh sách (architecture mục 7): `?page=1&pageSize=20` trả
 * `{ items, total, page, pageSize }`; `?format=xlsx` tải file Excel với cùng bộ lọc và phạm vi (Story
 * 6.1), bỏ qua `page`, `pageSize`, tối đa `EXPORT_MAX_ROWS` dòng. Chỉ import `zod`: các file schema
 * khác import file này, không có import vòng.
 */

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** Số dòng dữ liệu tối đa của một file xuất; nhiều hơn thì 413 `EXPORT_TOO_LARGE`. */
export const EXPORT_MAX_ROWS = 50_000;

/** Giá trị nhận được của `format`. */
export const EXPORT_FORMATS = ['xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Danh sách có phân trang (architecture mục 7). */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Trường dùng chung của query danh sách: số trang nhận chuỗi (query string) rồi đổi sang số;
 * `format` chỉ nhận `xlsx`. `pageSize` không có giới hạn trên ở trường (trường không thấy `format`):
 * schema dùng các trường này phải thêm `.superRefine(checkJsonPageSize)`.
 */
export const PAGING_FIELDS = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).default(DEFAULT_PAGE_SIZE),
  format: z.enum(EXPORT_FORMATS).optional(),
};

/** Phần phân trang của query đã parse. */
export interface PagingQuery {
  page: number;
  pageSize: number;
  format?: ExportFormat;
}

/**
 * Giới hạn `pageSize` ≤ `MAX_PAGE_SIZE` chỉ áp cho danh sách JSON (không có `format`): lỗi `too_big`
 * ở trường `pageSize`, cùng thông điệp như `.max(MAX_PAGE_SIZE)`. Khi xuất file thì bỏ qua
 * `page`, `pageSize`, nên không kiểm.
 */
export function checkJsonPageSize(query: PagingQuery, ctx: z.RefinementCtx<PagingQuery>): void {
  if (query.format !== 'xlsx' && query.pageSize > MAX_PAGE_SIZE) {
    ctx.addIssue({
      code: 'too_big',
      origin: 'number',
      maximum: MAX_PAGE_SIZE,
      inclusive: true,
      input: query.pageSize,
      path: ['pageSize'],
    });
  }
}
