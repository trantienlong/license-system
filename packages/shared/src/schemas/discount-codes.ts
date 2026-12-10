import { z } from 'zod';
import { type DiscountRejectReason, discountValueIssue } from '../discount';
import { DiscountType } from '../enums';
import { isCalendarDate } from './audit-logs';
import { PLAN_PRICE_MAX, PLAN_PRICE_MESSAGE } from './plans';

/**
 * Mã giảm giá (Story 2.6, FR-50). Schema body của `/api/admin/discount-codes`, dùng chung cho Drawer
 * tạo / sửa của trang Mã giảm giá và ô mã giảm giá (Story 2.7, 2.9). `z.object` thường để form lấy
 * `.shape`; điều kiện giữa các trường là refine ở cấp object, issue gắn `path` của trường. Khóa lạ
 * bị bỏ (kể cả `usedCount`: lượt dùng chỉ đổi khi xác nhận / void đơn).
 *
 * Hiệu lực chọn theo ngày giờ VN (Notes của story, phương án (a)): `startDate` là 00:00:00 và
 * `endDate` là 23:59:59 giờ VN của ngày đó; null là không giới hạn đầu đó.
 */

export const DISCOUNT_CODE_MAX_LENGTH = 30;
/** Mã sau khi trim và đổi chữ hoa. */
export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9_-]+$/;
export const DISCOUNT_MAX_USES_MAX = 1_000_000_000;
/** Số gói tối đa trong danh sách gói áp dụng của một mã. */
export const DISCOUNT_PLAN_IDS_MAX = 500;

export const DISCOUNT_CODE_REQUIRED_MESSAGE = 'Nhập mã.';
export const DISCOUNT_CODE_PATTERN_MESSAGE = 'Mã chỉ gồm chữ không dấu, số, - và _.';
export const DISCOUNT_VALUE_REQUIRED_MESSAGE = 'Nhập giá trị giảm.';
export const DISCOUNT_DATE_MESSAGE = 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.';
export const DISCOUNT_DATE_ORDER_MESSAGE = 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.';
export const DISCOUNT_MAX_USES_MESSAGE = 'Lượt tối đa phải là số nguyên từ 1 đến 1.000.000.000.';
export const DISCOUNT_PLAN_DUPLICATE_MESSAGE = 'Danh sách gói có gói bị trùng.';
/** Server báo ở trường `planIds` khi có gói không tồn tại hoặc đã xóa mềm. */
export const DISCOUNT_PLAN_UNKNOWN_MESSAGE = 'Có gói không tồn tại hoặc đã bị xóa.';

/** Mã: trim, đổi chữ hoa, 1–30 ký tự. Chưa kiểm ký tự (`validate` nhận cả mã lạ). */
const codeText = z
  .string({ error: DISCOUNT_CODE_REQUIRED_MESSAGE })
  .trim()
  .toUpperCase()
  .min(1, { error: DISCOUNT_CODE_REQUIRED_MESSAGE, abort: true })
  .max(DISCOUNT_CODE_MAX_LENGTH, { error: `Mã tối đa ${DISCOUNT_CODE_MAX_LENGTH} ký tự.` });

const code = codeText.regex(DISCOUNT_CODE_PATTERN, { error: DISCOUNT_CODE_PATTERN_MESSAGE });

const type = z.enum(DiscountType, { error: 'Chọn loại mã: phần trăm hoặc số tiền.' });

/** Chỉ kiểm là số; giới hạn theo loại do `discountValueIssue` kiểm ở cấp object. */
const value = z.number({
  error: (issue) =>
    issue.input === undefined || issue.input === null
      ? DISCOUNT_VALUE_REQUIRED_MESSAGE
      : 'Giá trị giảm phải là số.',
});

/** Ngày `YYYY-MM-DD` có thật trên lịch, hoặc null (không giới hạn). */
const calendarDate = z
  .string({ error: DISCOUNT_DATE_MESSAGE })
  .refine(isCalendarDate, { error: DISCOUNT_DATE_MESSAGE })
  .nullable();

/** Ô trống (`null` của `InputNumber`) là không giới hạn lượt. */
const maxUses = z
  .number({ error: DISCOUNT_MAX_USES_MESSAGE })
  .int({ error: DISCOUNT_MAX_USES_MESSAGE })
  .min(1, { error: DISCOUNT_MAX_USES_MESSAGE })
  .max(DISCOUNT_MAX_USES_MAX, { error: DISCOUNT_MAX_USES_MESSAGE })
  .nullable();

/** id gói chữ thường như trong DB, không trùng. Rỗng là áp cho mọi gói. */
const planIds = z
  .array(z.uuid({ error: 'Mã gói không hợp lệ.' }).toLowerCase(), {
    error: 'Danh sách gói không hợp lệ.',
  })
  .max(DISCOUNT_PLAN_IDS_MAX, { error: `Tối đa ${DISCOUNT_PLAN_IDS_MAX} gói.` })
  .refine((ids) => new Set(ids).size === ids.length, { error: DISCOUNT_PLAN_DUPLICATE_MESSAGE });

const isActive = z.boolean({ error: 'Chọn bật hoặc tắt mã.' });

interface CrossFields {
  type?: DiscountType;
  value?: number;
  startDate?: string | null;
  endDate?: string | null;
}

/**
 * Điều kiện giữa các trường, chỉ khi cả hai trường liên quan có mặt: `value` hợp lệ theo `type`
 * (path `value`), `endDate ≥ startDate` (path `endDate`). Không chạy khi một trường đã sai kiểu.
 */
function checkCrossFields(data: CrossFields, ctx: z.RefinementCtx<CrossFields>): void {
  if (data.type !== undefined && data.value !== undefined) {
    const issue = discountValueIssue(data.type, data.value);
    if (issue !== null) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: issue });
    }
  }
  const { startDate, endDate } = data;
  if (
    typeof startDate === 'string' &&
    typeof endDate === 'string' &&
    isCalendarDate(startDate) &&
    isCalendarDate(endDate) &&
    endDate < startDate
  ) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: DISCOUNT_DATE_ORDER_MESSAGE });
  }
}

/**
 * Body của `POST /discount-codes`. Thiếu ngày, lượt tối đa thì là null (không giới hạn); thiếu gói
 * thì `[]` (mọi gói); mặc định bật.
 */
export const discountCodeCreateSchema = z
  .object({
    code,
    type,
    value,
    startDate: calendarDate.default(null),
    endDate: calendarDate.default(null),
    maxUses: maxUses.default(null),
    planIds: planIds.default([]),
    isActive: isActive.default(true),
  })
  .superRefine(checkCrossFields);
export type DiscountCodeCreateInput = z.input<typeof discountCodeCreateSchema>;
export type DiscountCodeCreate = z.output<typeof discountCodeCreateSchema>;

/**
 * Body của `PATCH /discount-codes/:id`: chỉ các trường gửi lên mới đổi. Khai báo lại từng trường với
 * `.optional()`, không default (`PATCH {}` không đổi gì). Điều kiện giữa hai trường chỉ kiểm khi
 * cả hai có mặt; server kiểm lại trên giá trị đã gộp với mã đang lưu.
 */
export const discountCodeUpdateSchema = z
  .object({
    code: code.optional(),
    type: type.optional(),
    value: value.optional(),
    startDate: calendarDate.optional(),
    endDate: calendarDate.optional(),
    maxUses: maxUses.optional(),
    planIds: planIds.optional(),
    isActive: isActive.optional(),
  })
  .superRefine(checkCrossFields);
export type DiscountCodeUpdateInput = z.input<typeof discountCodeUpdateSchema>;
export type DiscountCodeUpdate = z.output<typeof discountCodeUpdateSchema>;

/**
 * Body của `POST /discount-codes/validate`. Mã chỉ trim và đổi chữ hoa (mã sai ký tự cũng là mã
 * không tồn tại, không phải lỗi 400). Không có `planId` (đơn tự nhập thời hạn) thì mã có danh sách
 * gói bị từ chối.
 */
export const discountValidateSchema = z.object({
  code: codeText,
  planId: z.uuid({ error: 'Mã gói không hợp lệ.' }).toLowerCase().nullish(),
  listPrice: z
    .number({
      error: (issue) =>
        issue.input === undefined || issue.input === null ? 'Nhập giá.' : PLAN_PRICE_MESSAGE,
    })
    .int({ error: PLAN_PRICE_MESSAGE })
    .min(0, { error: PLAN_PRICE_MESSAGE })
    .max(PLAN_PRICE_MAX, { error: PLAN_PRICE_MESSAGE }),
});
export type DiscountValidateInput = z.input<typeof discountValidateSchema>;
export type DiscountValidate = z.output<typeof discountValidateSchema>;

/** Một mã của `GET /discount-codes` (mã chưa xóa, mới tạo trước). */
export interface DiscountCodeItem {
  id: string;
  /** Chữ hoa. */
  code: string;
  type: DiscountType;
  /** % (1–100) hoặc VND. */
  value: number;
  /** ISO 8601 (UTC): 00:00:00 giờ VN của ngày bắt đầu; null là không giới hạn. */
  startsAt: string | null;
  /** ISO 8601 (UTC): 23:59:59 giờ VN của ngày kết thúc; null là không giới hạn. */
  endsAt: string | null;
  /** null là không giới hạn lượt. */
  maxUses: number | null;
  usedCount: number;
  /** Rỗng là mọi gói. */
  planIds: string[];
  isActive: boolean;
  /** ISO 8601 (UTC). */
  createdAt: string;
  /** ISO 8601 (UTC). */
  updatedAt: string;
}

/** Kết quả của `POST /discount-codes/validate`. Mã bị từ chối luôn giảm 0. */
export type DiscountValidateResult =
  | { valid: true; discountAmount: number }
  | { valid: false; discountAmount: 0; reason: DiscountRejectReason };
