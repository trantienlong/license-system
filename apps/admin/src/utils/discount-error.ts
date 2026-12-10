import { DISCOUNT_REJECT_REASON_LABELS, type DiscountRejectReason } from '@license-system/shared';
import { apiErrorDetails, apiErrorMessage } from './api-error';

function isRejectReason(value: unknown): value is DiscountRejectReason {
  return typeof value === 'string' && Object.hasOwn(DISCOUNT_REJECT_REASON_LABELS, value);
}

/**
 * Câu lỗi của mã giảm giá bị từ chối (422 `DISCOUNT_INVALID` của báo giá / tạo đơn): lý do cụ thể
 * theo `details.reason` (cùng câu API trả trong `message`); không có lý do hợp lệ thì như
 * `apiErrorMessage` (thông điệp chung của mã lỗi).
 */
export function discountErrorMessage(err: unknown): string {
  const reason = apiErrorDetails(err).reason;
  return isRejectReason(reason) ? DISCOUNT_REJECT_REASON_LABELS[reason] : apiErrorMessage(err);
}
