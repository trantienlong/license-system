import { z } from 'zod';
import { DurationUnit, type OrderStatus, type OrderType } from '../enums';
import { DISCOUNT_CODE_MAX_LENGTH } from './discount-codes';
import { intInRange, optionalText, trimmedText } from './fields';
import {
  PLAN_DURATION_VALUE_MAX,
  PLAN_DURATION_VALUE_MESSAGE,
  PLAN_PRICE_MAX,
  PLAN_PRICE_MESSAGE,
} from './plans';

/**
 * Đơn hàng (Story 2.7, FR-40, FR-41, FR-46, FR-50). Schema body của `/api/admin/orders` (báo giá,
 * tạo đơn) và phần `order` khi tạo khách "Chờ thanh toán", dùng chung cho ô Gói / Tự nhập thời hạn
 * của Drawer Tạo khách (và RenewModal ở Story 2.9).
 *
 * Điều khoản của đơn là một trong hai: chọn gói (`planId`; thời hạn, giá lấy từ gói lúc tạo) hoặc
 * tự nhập thời hạn (`durationValue` + `durationUnit` + `listPrice`, không có gói). Mã giảm giá tùy
 * chọn, trim và đổi chữ hoa; rỗng là không dùng mã. Ba schema dùng chung một shape và một refine
 * ở cấp object (`z.object(...).superRefine`, không `.extend` schema đã refine), nên form vẫn lấy
 * được `.shape`. Khóa lạ bị bỏ.
 */

export const ORDER_NOTE_MAX_LENGTH = 1000;

export const ORDER_TERMS_REQUIRED_MESSAGE = 'Chọn gói hoặc tự nhập thời hạn.';
export const ORDER_TERMS_BOTH_MESSAGE = 'Chọn gói hoặc tự nhập thời hạn, không chọn cả hai.';
export const ORDER_PLAN_INVALID_MESSAGE = 'Gói không hợp lệ.';
/** Server báo ở trường `planId` (`order.planId` khi tạo khách) khi gói đã xóa hoặc ngừng bán. */
export const ORDER_PLAN_UNAVAILABLE_MESSAGE = 'Gói không tồn tại hoặc đã ngừng bán.';
export const ORDER_DURATION_VALUE_REQUIRED_MESSAGE = 'Nhập thời hạn.';
export const ORDER_DURATION_UNIT_MESSAGE = 'Chọn đơn vị thời hạn: ngày, tháng hoặc năm.';
export const ORDER_LIST_PRICE_REQUIRED_MESSAGE = 'Nhập giá.';
export const ORDER_CUSTOMER_REQUIRED_MESSAGE = 'Chọn khách.';
export const ORDER_CUSTOMER_INVALID_MESSAGE = 'Khách không hợp lệ.';

/** Shape chung của điều khoản đơn. Mọi trường tùy chọn; refine `checkOrderTerms` kiểm sự kết hợp. */
const TERMS = {
  planId: z.uuid({ error: ORDER_PLAN_INVALID_MESSAGE }).toLowerCase().nullish(),
  durationValue: intInRange(
    ORDER_DURATION_VALUE_REQUIRED_MESSAGE,
    PLAN_DURATION_VALUE_MESSAGE,
    1,
    PLAN_DURATION_VALUE_MAX,
  ).nullish(),
  durationUnit: z.enum(DurationUnit, { error: ORDER_DURATION_UNIT_MESSAGE }).nullish(),
  listPrice: intInRange(
    ORDER_LIST_PRICE_REQUIRED_MESSAGE,
    PLAN_PRICE_MESSAGE,
    0,
    PLAN_PRICE_MAX,
  ).nullish(),
  discountCode: optionalText(
    z
      .string({ error: 'Mã giảm giá phải là chuỗi ký tự.' })
      .trim()
      .toUpperCase()
      .max(DISCOUNT_CODE_MAX_LENGTH, { error: `Mã tối đa ${DISCOUNT_CODE_MAX_LENGTH} ký tự.` }),
  ).optional(),
};

interface TermsFields {
  planId?: string | null;
  durationValue?: number | null;
  durationUnit?: DurationUnit | null;
  listPrice?: number | null;
}

function present<T>(value: T | null | undefined): value is T {
  return value !== undefined && value !== null;
}

/**
 * Gói hoặc tự nhập, không cả hai: có gói mà có trường tự nhập → issue `planId`; không gói và không
 * trường tự nhập nào → issue `planId`; tự nhập thì mỗi trường thiếu một issue riêng (`durationValue`,
 * `durationUnit`, `listPrice`).
 */
function checkOrderTerms(data: TermsFields, ctx: z.RefinementCtx<TermsFields>): void {
  const manual = [data.durationValue, data.durationUnit, data.listPrice].some(present);
  if (present(data.planId)) {
    if (manual) {
      ctx.addIssue({ code: 'custom', path: ['planId'], message: ORDER_TERMS_BOTH_MESSAGE });
    }
    return;
  }
  if (!manual) {
    ctx.addIssue({ code: 'custom', path: ['planId'], message: ORDER_TERMS_REQUIRED_MESSAGE });
    return;
  }
  if (!present(data.durationValue)) {
    ctx.addIssue({
      code: 'custom',
      path: ['durationValue'],
      message: ORDER_DURATION_VALUE_REQUIRED_MESSAGE,
    });
  }
  if (!present(data.durationUnit)) {
    ctx.addIssue({ code: 'custom', path: ['durationUnit'], message: ORDER_DURATION_UNIT_MESSAGE });
  }
  if (!present(data.listPrice)) {
    ctx.addIssue({
      code: 'custom',
      path: ['listPrice'],
      message: ORDER_LIST_PRICE_REQUIRED_MESSAGE,
    });
  }
}

/** Phần `order` của body tạo khách "Chờ thanh toán" (khách là khách vừa tạo). */
export const orderTermsSchema = z.object(TERMS).superRefine(checkOrderTerms);
export type OrderTermsInput = z.input<typeof orderTermsSchema>;
export type OrderTerms = z.output<typeof orderTermsSchema>;

/**
 * Body của `POST /orders/quote`: điều khoản và khách tùy chọn. Không có khách (Drawer tạo khách
 * mới) thì hạn trước là null và hạn mới tính từ hôm nay.
 */
export const orderQuoteSchema = z
  .object({
    ...TERMS,
    customerId: z.uuid({ error: ORDER_CUSTOMER_INVALID_MESSAGE }).toLowerCase().nullish(),
  })
  .superRefine(checkOrderTerms);
export type OrderQuoteInput = z.input<typeof orderQuoteSchema>;
export type OrderQuote = z.output<typeof orderQuoteSchema>;

/** Body của `POST /orders`: đơn chờ thanh toán cho một khách có sẵn. Thiếu ghi chú thì là null. */
export const orderCreateSchema = z
  .object({
    ...TERMS,
    customerId: z
      .uuid({
        error: (issue) =>
          issue.input === undefined || issue.input === null
            ? ORDER_CUSTOMER_REQUIRED_MESSAGE
            : ORDER_CUSTOMER_INVALID_MESSAGE,
      })
      .toLowerCase(),
    note: optionalText(trimmedText('Ghi chú', ORDER_NOTE_MAX_LENGTH)).default(null),
  })
  .superRefine(checkOrderTerms);
export type OrderCreateInput = z.input<typeof orderCreateSchema>;
export type OrderCreate = z.output<typeof orderCreateSchema>;

/**
 * Một đơn như API trả về (tạo, hủy, đơn kèm khách vừa tạo). Thời điểm là ISO 8601 (UTC), null khi
 * chưa có. Tiền là số nguyên VND.
 */
export interface OrderItem {
  id: string;
  customerId: string;
  /** Tiền tố cấu hình + 6 ký tự, ví dụ `LIC7K2Q9M`. */
  transferCode: string;
  type: OrderType;
  status: OrderStatus;
  /** null: đơn tự nhập thời hạn. */
  planId: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  listPrice: number;
  /** Mã giảm giá chốt lúc tạo đơn; null khi không dùng mã. */
  discountCodeId: string | null;
  discountAmount: number;
  amountDue: number;
  note: string | null;
  createdById: string;
  createdAt: string;
  cancelledById: string | null;
  cancelledAt: string | null;
}

/**
 * `GET /orders/:id/payment-info` (Story 2.8): thông tin chuyển khoản của một đơn chờ, cho Modal QR.
 * `bank` là ngân hàng nhận tiền đã lưu ở Cấu hình (`bankName` là tên viết tắt theo BIN).
 */
export interface OrderPaymentInfo {
  orderId: string;
  /** Nội dung chuyển khoản, ví dụ `LIC7K2Q9M`. */
  transferCode: string;
  /** Số phải trả, VND số nguyên. */
  amountDue: number;
  bank: {
    bankName: string;
    accountNo: string;
    accountName: string;
  };
}

/** Kết quả của `POST /orders/quote` (không ghi gì). */
export interface OrderQuoteResult {
  listPrice: number;
  discountAmount: number;
  amountDue: number;
  /** Hạn hiện tại của khách (ISO UTC); null khi không có khách hoặc khách chưa kích hoạt. */
  prevExpiresAt: string | null;
  /** Hạn sau khi đơn được xác nhận nếu xác nhận ngay bây giờ: 23:59:59 giờ VN. */
  newExpiresAt: string;
}
