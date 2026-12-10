import { DiscountType } from './enums';
import { PLAN_PRICE_MAX } from './schemas/plans';

/**
 * Mã giảm giá (Story 2.6, FR-50): tính tiền giảm, giới hạn giá trị theo loại và lý do từ chối mã.
 * Một nguồn cho API (`/discount-codes/validate`, tạo đơn ở Story 2.7, xác nhận ở Story 2.9), Drawer
 * mã giảm giá và RenewModal. Tiền là số nguyên VND (AGENTS.md quy tắc 6).
 */

/** Giá trị lớn nhất của mã PERCENT (giảm 100%). */
export const DISCOUNT_PERCENT_MAX = 100;
/** Giá trị lớn nhất của mã FIXED (VND): bằng giá gói lớn nhất. */
export const DISCOUNT_FIXED_MAX = PLAN_PRICE_MAX;

export const DISCOUNT_PERCENT_MESSAGE = `Phần trăm giảm phải là số nguyên từ 1 đến ${DISCOUNT_PERCENT_MAX}.`;
export const DISCOUNT_FIXED_MESSAGE = 'Số tiền giảm phải là số nguyên VND từ 1 đến 1.000.000.000.';

/** Nhãn tiếng Việt của loại mã (cột Loại, ô chọn loại của Drawer). */
export const DISCOUNT_TYPE_LABELS: Readonly<Record<DiscountType, string>> = Object.freeze({
  PERCENT: 'Phần trăm',
  FIXED: 'Số tiền',
});

/**
 * Tiền giảm (VND) của mã cho giá niêm yết `listPrice`. PERCENT làm tròn xuống tới đồng; FIXED là
 * `value`. Kết quả luôn trong `[0, listPrice]`, nên số phải trả (`listPrice - giảm`) không bao giờ âm.
 */
export function calcDiscount(
  listPrice: number,
  code: { type: DiscountType; value: number },
): number {
  const raw =
    code.type === DiscountType.PERCENT ? Math.floor((listPrice * code.value) / 100) : code.value;
  return Math.max(0, Math.min(raw, listPrice));
}

/**
 * Thông điệp lỗi của `value` theo loại mã, hoặc null khi hợp lệ: PERCENT là số nguyên 1–100, FIXED
 * là số nguyên 1–`DISCOUNT_FIXED_MAX`. Giá trị không phải số (ô trống của form) cũng báo lỗi.
 */
export function discountValueIssue(type: DiscountType, value: number): string | null {
  const percent = type === DiscountType.PERCENT;
  const max = percent ? DISCOUNT_PERCENT_MAX : DISCOUNT_FIXED_MAX;
  const valid = typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
  if (valid) {
    return null;
  }
  return percent ? DISCOUNT_PERCENT_MESSAGE : DISCOUNT_FIXED_MESSAGE;
}

/**
 * Lý do mã không dùng được, theo đúng thứ tự kiểm tra: nhiều lý do cùng đúng thì trả lý do đứng
 * trước. `EXHAUSTED` khi `maxUses` khác null và `usedCount ≥ maxUses`. `PLAN_NOT_APPLICABLE` khi mã
 * có danh sách gói mà gói của đơn không nằm trong đó (kể cả đơn tự nhập thời hạn, không có gói).
 */
export const DiscountRejectReason = {
  NOT_FOUND: 'NOT_FOUND',
  INACTIVE: 'INACTIVE',
  NOT_STARTED: 'NOT_STARTED',
  EXPIRED: 'EXPIRED',
  EXHAUSTED: 'EXHAUSTED',
  PLAN_NOT_APPLICABLE: 'PLAN_NOT_APPLICABLE',
} as const;
export type DiscountRejectReason = (typeof DiscountRejectReason)[keyof typeof DiscountRejectReason];

/** Câu tiếng Việt hiện dưới ô mã giảm giá khi mã bị từ chối. */
export const DISCOUNT_REJECT_REASON_LABELS: Readonly<Record<DiscountRejectReason, string>> =
  Object.freeze({
    NOT_FOUND: 'Mã giảm giá không tồn tại.',
    INACTIVE: 'Mã giảm giá đang tắt.',
    NOT_STARTED: 'Mã giảm giá chưa tới ngày áp dụng.',
    EXPIRED: 'Mã giảm giá đã hết hạn.',
    EXHAUSTED: 'Mã giảm giá đã hết lượt.',
    PLAN_NOT_APPLICABLE: 'Mã giảm giá không áp dụng cho gói này.',
  });
