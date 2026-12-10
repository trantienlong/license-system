import { z } from 'zod';
import { DurationUnit } from '../enums';
import { optionalText, trimmedText } from './fields';

/**
 * Gói dịch vụ và bảng giá (Story 2.3, FR-30 đến FR-32). Schema body của `/api/admin/plans`, dùng
 * chung cho Drawer tạo / sửa của trang Gói & giá. `z.object` thường để form lấy `.shape`. Khóa lạ
 * bị bỏ. Thông điệp viết sẵn ở đây để API và form báo giống nhau.
 */

export const PLAN_NAME_MAX_LENGTH = 100;
export const PLAN_DESCRIPTION_MAX_LENGTH = 500;
export const PLAN_DURATION_VALUE_MAX = 3650;
/** VND. Vừa cột `Int` của PostgreSQL. */
export const PLAN_PRICE_MAX = 1_000_000_000;
export const PLAN_MAX_DEVICES_MAX = 100;
/** Số gói tối đa của một lần sắp xếp. */
export const PLAN_REORDER_MAX = 500;

export const PLAN_DURATION_VALUE_MESSAGE = `Thời hạn phải là số nguyên từ 1 đến ${PLAN_DURATION_VALUE_MAX}.`;
export const PLAN_PRICE_MESSAGE = 'Giá phải là số nguyên VND từ 0 đến 1.000.000.000.';
export const PLAN_MAX_DEVICES_MESSAGE = `Số máy phải là số nguyên từ 1 đến ${PLAN_MAX_DEVICES_MAX}.`;
export const PLAN_REORDER_DUPLICATE_MESSAGE = 'Danh sách gói có gói bị trùng.';

/**
 * Số nguyên trong `[min, max]`. Ô trống (`undefined`, `null` của `InputNumber`) báo `emptyMessage`,
 * còn lại (số lẻ, ngoài khoảng, sai kiểu) báo `rangeMessage`.
 */
function intInRange(emptyMessage: string, rangeMessage: string, min: number, max: number) {
  return z
    .number({
      error: (issue) =>
        issue.input === undefined || issue.input === null ? emptyMessage : rangeMessage,
    })
    .int({ error: rangeMessage })
    .min(min, { error: rangeMessage })
    .max(max, { error: rangeMessage });
}

// Không dùng `trimmedText`: thiếu tên (ô trống của form là `undefined`) phải báo "Nhập tên gói.".
const name = z
  .string({ error: 'Nhập tên gói.' })
  .trim()
  .min(1, { error: 'Nhập tên gói.' })
  .max(PLAN_NAME_MAX_LENGTH, { error: `Tên gói tối đa ${PLAN_NAME_MAX_LENGTH} ký tự.` });

const description = optionalText(trimmedText('Mô tả', PLAN_DESCRIPTION_MAX_LENGTH));

const durationValue = intInRange(
  'Nhập thời hạn.',
  PLAN_DURATION_VALUE_MESSAGE,
  1,
  PLAN_DURATION_VALUE_MAX,
);

const durationUnit = z.enum(DurationUnit, { error: 'Chọn đơn vị thời hạn: ngày, tháng hoặc năm.' });

const price = intInRange('Nhập giá.', PLAN_PRICE_MESSAGE, 0, PLAN_PRICE_MAX);

const maxDevices = intInRange('Nhập số máy.', PLAN_MAX_DEVICES_MESSAGE, 1, PLAN_MAX_DEVICES_MAX);

const isActive = z.boolean({ error: 'Chọn đang bán hoặc ngừng bán.' });

const isDefaultRenewal = z.boolean({ error: 'Chọn có hoặc không đặt làm gói mặc định.' });

/**
 * Body của `POST /plans`. Thiếu mô tả thì là `null`; số máy mặc định 1; mặc định đang bán, không là
 * gói mặc định khi gia hạn. `sortOrder` do server đặt (cuối danh sách).
 */
export const planCreateSchema = z.object({
  name,
  description: description.default(null),
  durationValue,
  durationUnit,
  price,
  maxDevices: maxDevices.default(1),
  isActive: isActive.default(true),
  isDefaultRenewal: isDefaultRenewal.default(false),
});
export type PlanCreateInput = z.input<typeof planCreateSchema>;
export type PlanCreate = z.output<typeof planCreateSchema>;

/**
 * Body của `PATCH /plans/:id`: chỉ các trường gửi lên mới đổi. Khai báo lại từng trường với
 * `.optional()`, không dùng `.partial()` của schema tạo: trường có `.default()` sẽ tự điền, khi đó
 * `PATCH {}` thành mở bán lại gói. `isDefaultRenewal: true` bỏ cờ của gói mặc định cũ.
 */
export const planUpdateSchema = z.object({
  name: name.optional(),
  description: description.optional(),
  durationValue: durationValue.optional(),
  durationUnit: durationUnit.optional(),
  price: price.optional(),
  maxDevices: maxDevices.optional(),
  isActive: isActive.optional(),
  isDefaultRenewal: isDefaultRenewal.optional(),
});
export type PlanUpdateInput = z.input<typeof planUpdateSchema>;
export type PlanUpdate = z.output<typeof planUpdateSchema>;

/**
 * Body của `POST /plans/reorder`: id mọi gói chưa xóa theo thứ tự mới (id đổi sang chữ thường như
 * trong DB). Trùng id thì lỗi ở trường `ids`; tập id khác tập gói chưa xóa thì server trả 409.
 */
export const planReorderSchema = z.object({
  ids: z
    .array(z.uuid({ error: 'Mã gói không hợp lệ.' }).toLowerCase(), {
      error: 'Danh sách gói không hợp lệ.',
    })
    .min(1, { error: 'Chọn ít nhất một gói.' })
    .max(PLAN_REORDER_MAX, { error: `Tối đa ${PLAN_REORDER_MAX} gói.` })
    .refine((ids) => new Set(ids).size === ids.length, {
      error: PLAN_REORDER_DUPLICATE_MESSAGE,
    }),
});
export type PlanReorderInput = z.input<typeof planReorderSchema>;
export type PlanReorder = z.output<typeof planReorderSchema>;

/**
 * Một gói của `GET /plans` (gói chưa xóa, sắp `sortOrder` tăng rồi `createdAt`, `id`). STAFF chỉ
 * nhận gói đang bán.
 */
export interface PlanItem {
  id: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  /** VND, số nguyên. */
  price: number;
  maxDevices: number;
  sortOrder: number;
  isActive: boolean;
  /** Gói mặc định khi gia hạn: tối đa một gói. */
  isDefaultRenewal: boolean;
  /** ISO 8601 (UTC). */
  createdAt: string;
  /** ISO 8601 (UTC). */
  updatedAt: string;
}
