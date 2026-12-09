import { z } from 'zod';

/**
 * Trường dùng chung cho các schema form (cấu hình, nhân viên). Nội bộ của `schemas/`: không
 * re-export qua `index.ts`.
 */

/** Chuỗi được trim, dài tối đa `max` ký tự (`min` mặc định 0: được để trống). */
export function trimmedText(label: string, max: number, min = 0) {
  const schema = z.string({ error: `${label} phải là chuỗi ký tự.` }).trim();
  return (min > 0 ? schema.min(min, { error: `Nhập ${label.toLowerCase()}.` }) : schema).max(max, {
    error: `${label} tối đa ${max} ký tự.`,
  });
}

/** Số điện thoại: chữ số, khoảng trắng và `+ ( ) . -`. Rỗng cũng khớp. */
export const PHONE_PATTERN = /^[0-9+().\s-]*$/;
export const PHONE_PATTERN_MESSAGE =
  'Số điện thoại chỉ gồm chữ số, khoảng trắng và các ký tự + ( ) . -';
