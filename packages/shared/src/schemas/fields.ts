import { z } from 'zod';

/**
 * Trường dùng chung cho các schema form (cấu hình, nhân viên, gói, khách, đơn). Nội bộ của `schemas/`:
 * không re-export qua `index.ts`.
 */

/** Chuỗi được trim, dài tối đa `max` ký tự (`min` mặc định 0: được để trống). */
export function trimmedText(label: string, max: number, min = 0) {
  const schema = z.string({ error: `${label} phải là chuỗi ký tự.` }).trim();
  return (min > 0 ? schema.min(min, { error: `Nhập ${label.toLowerCase()}.` }) : schema).max(max, {
    error: `${label} tối đa ${max} ký tự.`,
  });
}

/** Độ dài tối đa của lý do (khóa khách, đặt hạn tùy chỉnh, hủy giao dịch), sau khi trim. */
export const REASON_MAX_LENGTH = 500;

/**
 * Lý do bắt buộc: trim, 1 đến `REASON_MAX_LENGTH` ký tự. Thiếu, sai kiểu hoặc chỉ có khoảng trắng
 * thì báo `emptyMessage` (ô trống của form là `undefined`).
 */
export function reasonText(emptyMessage: string) {
  return z
    .string({ error: emptyMessage })
    .trim()
    .min(1, { error: emptyMessage })
    .max(REASON_MAX_LENGTH, { error: `Lý do tối đa ${REASON_MAX_LENGTH} ký tự.` });
}

/** Chuỗi tùy chọn: `''` hoặc `null` thành `null`. */
export function optionalText<T extends z.ZodType<string, string>>(schema: T) {
  return schema.nullable().transform((value) => (value === '' ? null : value));
}

/**
 * Số nguyên trong `[min, max]`. Ô trống (`undefined`, `null` của `InputNumber`) báo `emptyMessage`,
 * còn lại (số lẻ, ngoài khoảng, sai kiểu) báo `rangeMessage`. Dùng cho gói và điều khoản của đơn.
 */
export function intInRange(emptyMessage: string, rangeMessage: string, min: number, max: number) {
  return z
    .number({
      error: (issue) =>
        issue.input === undefined || issue.input === null ? emptyMessage : rangeMessage,
    })
    .int({ error: rangeMessage })
    .min(min, { error: rangeMessage })
    .max(max, { error: rangeMessage });
}

/** Số điện thoại: chữ số, khoảng trắng và `+ ( ) . -`. Rỗng cũng khớp. */
export const PHONE_PATTERN = /^[0-9+().\s-]*$/;
export const PHONE_PATTERN_MESSAGE =
  'Số điện thoại chỉ gồm chữ số, khoảng trắng và các ký tự + ( ) . -';

/**
 * Tên đăng nhập (nhân viên, khách) sau khi trim và đổi chữ thường: chữ không dấu, số, `.`, `_`, `-`;
 * bắt đầu bằng chữ hoặc số.
 */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

const emailSchema = z.email();

/**
 * Họ tên bắt buộc, trim, tối đa `max` ký tự. Không dùng `trimmedText`: thiếu họ tên (ô trống của
 * form là `undefined`) phải báo "Nhập họ tên.".
 */
export function fullNameText(max: number) {
  return z
    .string({ error: 'Nhập họ tên.' })
    .trim()
    .min(1, { error: 'Nhập họ tên.' })
    .max(max, { error: `Họ tên tối đa ${max} ký tự.` });
}

/** Tên đăng nhập bắt buộc: trim, đổi chữ thường, rồi kiểm tra độ dài và `USERNAME_PATTERN`. */
export function usernameText(max: number) {
  return z
    .string({ error: 'Nhập tên đăng nhập.' })
    .trim()
    .toLowerCase()
    .min(1, { error: 'Nhập tên đăng nhập.', abort: true })
    .max(max, { error: `Tên đăng nhập tối đa ${max} ký tự.` })
    .regex(USERNAME_PATTERN, { error: 'Tên đăng nhập chỉ gồm chữ không dấu, số và . _ -' });
}

/** Số điện thoại tùy chọn (`''` / null thành null), tối đa `max` ký tự, theo `PHONE_PATTERN`. */
export function optionalPhone(max: number) {
  return optionalText(
    trimmedText('Số điện thoại', max).regex(PHONE_PATTERN, { error: PHONE_PATTERN_MESSAGE }),
  );
}

/** Email tùy chọn (`''` / null thành null), tối đa `max` ký tự. */
export function optionalEmail(max: number) {
  return optionalText(
    trimmedText('Email', max).refine(
      (value) => value === '' || emailSchema.safeParse(value).success,
      { error: 'Email không đúng định dạng.' },
    ),
  );
}
