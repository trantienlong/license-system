import {
  DURATION_UNIT_LABELS,
  ERROR_MESSAGES,
  ErrorCode,
  RECEIPT_IMAGE_TOO_LARGE_MESSAGE,
  formatVnd,
  type DurationUnit,
  type OrderPaymentInput,
  type PaymentMethod,
} from '@license-system/shared';
import type { FormInstance, UploadFile } from 'antd';
import type { Dayjs } from 'dayjs';
import { RECEIPT_IMAGE_FIELD } from '../api/form-data';
import { apiErrorCode, apiFieldErrors } from './api-error';

/** Ô "đã thu" trong form (`PaymentFields`): dưới `payment`, ảnh ở `receiptImage`. */
export interface PaymentFormValues {
  payment?: {
    amountReceived?: number | null;
    paidAt?: Dayjs | null;
    paymentMethod?: PaymentMethod;
  };
  receiptImage?: UploadFile[];
}

export interface PaymentFromForm {
  payment: OrderPaymentInput;
  receiptImage?: File;
}

/**
 * Giá trị các ô "đã thu" thành `payment` của API (ngày nhận ISO, trống thì vắng = lúc xác nhận) và
 * file ảnh biên lai (nếu đã chọn).
 */
export function paymentFromForm(values: PaymentFormValues): PaymentFromForm {
  const { amountReceived, paidAt, paymentMethod } = values.payment ?? {};
  const file = values.receiptImage?.[0]?.originFileObj;
  // Ô trống đã bị rule của form chặn; nếu vẫn lọt thì API trả lỗi đúng ô.
  return {
    payment: {
      amountReceived: amountReceived as number,
      paymentMethod: paymentMethod as PaymentMethod,
      paidAt: paidAt ? paidAt.toISOString() : undefined,
    },
    ...(file && { receiptImage: file }),
  };
}

type NamePath = (string | number)[];

/** Form có ô `name` (đã đăng ký, đang hiện). */
function hasField(form: FormInstance, name: NamePath): boolean {
  const key = name.join('.');
  return form.getFieldsError().some((field) => field.name.join('.') === key);
}

/** Tên ô của field lỗi API: `receiptImage`, `payment.*` giữ nguyên, còn lại thêm `prefix`. */
function fieldName(field: string, prefix: string): NamePath {
  const full =
    field === RECEIPT_IMAGE_FIELD || field.startsWith('payment.') ? field : `${prefix}${field}`;
  return full.split('.');
}

/**
 * Gắn lỗi API của phần "đã thu" vào ô của form: `RECEIPT_REQUIRED` và `PAYLOAD_TOO_LARGE` (ảnh quá
 * 5 MB) dưới ô Ảnh biên lai, `DISCOUNT_EXHAUSTED` dưới ô Mã giảm giá (khi form có ô đó), lỗi từng
 * trường (`VALIDATION_ERROR`) dưới ô tương ứng (`prefix` + tên trường API, chỉ ô đang có trong form).
 * Trả `true` khi đã gắn được ít nhất một lỗi; `false` thì nơi gọi tự báo lỗi chung.
 */
export function applyPaymentError(form: FormInstance, err: unknown, prefix: string): boolean {
  const code = apiErrorCode(err);
  let errors: { name: NamePath; errors: string[] }[];
  if (code === ErrorCode.RECEIPT_REQUIRED) {
    errors = [{ name: [RECEIPT_IMAGE_FIELD], errors: [ERROR_MESSAGES.RECEIPT_REQUIRED] }];
  } else if (code === ErrorCode.PAYLOAD_TOO_LARGE) {
    errors = [{ name: [RECEIPT_IMAGE_FIELD], errors: [RECEIPT_IMAGE_TOO_LARGE_MESSAGE] }];
  } else if (code === ErrorCode.DISCOUNT_EXHAUSTED) {
    errors = [{ name: ['order', 'discountCode'], errors: [ERROR_MESSAGES.DISCOUNT_EXHAUSTED] }];
  } else {
    errors = apiFieldErrors(err).map(({ field, message }) => ({
      name: fieldName(field, prefix),
      errors: [message],
    }));
  }
  const shown = errors.filter(({ name }) => hasField(form, name));
  if (shown.length === 0) {
    return false;
  }
  form.setFields(shown);
  return true;
}

/** Tên gói, hoặc thời hạn tự nhập ("15 ngày"). */
export function termsLabel(
  planName: string | null,
  terms: { durationValue: number; durationUnit: DurationUnit },
): string {
  return planName ?? `${terms.durationValue} ${DURATION_UNIT_LABELS[terms.durationUnit]}`;
}

/** "Xác nhận đã thu 450.000 ₫ & kích hoạt" (khách chưa kích hoạt) hoặc "… & gia hạn". */
export function confirmButtonText(amount: number | null | undefined, activate: boolean): string {
  return `Xác nhận đã thu ${formatVnd(amount ?? 0)} & ${activate ? 'kích hoạt' : 'gia hạn'}`;
}
