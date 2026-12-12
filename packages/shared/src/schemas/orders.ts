import { z } from 'zod';
import { DurationUnit, OrderStatus, type OrderType, PaymentMethod } from '../enums';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, isCalendarDate } from './audit-logs';
import { DISCOUNT_CODE_MAX_LENGTH } from './discount-codes';
import { intInRange, optionalText, reasonText, trimmedText } from './fields';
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

/** Ảnh biên lai khi xác nhận đã thu (Story 2.9): JPEG, PNG hoặc WebP, tối đa 5 MB (lớn hơn thì 413). */
export const RECEIPT_IMAGE_MAX_BYTES = 5_242_880;
export const RECEIPT_IMAGE_TYPE_MESSAGE = 'Ảnh biên lai chỉ nhận JPEG, PNG hoặc WebP.';
export const RECEIPT_IMAGE_TOO_LARGE_MESSAGE = 'Ảnh biên lai tối đa 5 MB.';
/** Gửi ảnh biên lai cho thao tác không xác nhận đã thu (tạo đơn chờ, tạo khách không "Kích hoạt ngay"). */
export const RECEIPT_IMAGE_UNEXPECTED_MESSAGE = 'Chỉ gửi ảnh biên lai khi xác nhận đã thu.';
/** Ngày nhận tiền sau 23:59:59 hôm nay (giờ VN). */
export const ORDER_PAID_AT_FUTURE_MESSAGE = 'Ngày nhận không được sau hôm nay.';
/** Xác nhận ngay (`POST /orders?confirm=true`, "Kích hoạt ngay") mà không gửi `payment`. */
export const ORDER_PAYMENT_REQUIRED_MESSAGE = 'Nhập thông tin đã thu.';
/** Gửi `payment` khi tạo đơn chờ (`POST /orders` không có `confirm=true`). */
export const ORDER_PAYMENT_UNEXPECTED_MESSAGE = 'Chỉ gửi thông tin đã thu khi xác nhận ngay.';

/** Nhãn tiếng Việt của phương thức nhận tiền. */
export const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = Object.freeze({
  BANK_TRANSFER: 'Chuyển khoản',
  CASH: 'Tiền mặt',
});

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

/**
 * Thông tin đã thu khi xác nhận (FR-44, Story 2.9): body của `POST /orders/:id/confirm`, phần
 * `payment` của `POST /orders?confirm=true` và của tạo khách "Kích hoạt ngay". Số tiền thực nhận là
 * số nguyên VND; ngày nhận là ISO 8601 có múi giờ, vắng hoặc null thì là lúc xác nhận (server kiểm
 * thêm: không sau hôm nay theo giờ VN). Ảnh biên lai đi riêng ở field file `receiptImage`.
 */
export const orderPaymentSchema = z.object({
  amountReceived: intInRange(
    'Nhập số tiền thực nhận.',
    'Số tiền thực nhận phải là số nguyên VND từ 0 đến 1.000.000.000.',
    0,
    PLAN_PRICE_MAX,
  ),
  paidAt: z.iso.datetime({ offset: true, error: 'Ngày nhận không hợp lệ.' }).nullish(),
  paymentMethod: z.enum(PaymentMethod, {
    error: 'Chọn phương thức: chuyển khoản hoặc tiền mặt.',
  }),
});
export type OrderPaymentInput = z.input<typeof orderPaymentSchema>;
export type OrderPayment = z.output<typeof orderPaymentSchema>;

/**
 * Body của `POST /orders`: đơn chờ thanh toán cho một khách có sẵn. Thiếu ghi chú thì là null.
 * `payment` chỉ gửi kèm `?confirm=true` (Gia hạn nhanh, Story 2.9: tạo và xác nhận trong một
 * request); server kiểm sự kết hợp đó.
 */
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
    payment: orderPaymentSchema.optional(),
  })
  .superRefine(checkOrderTerms);
export type OrderCreateInput = z.input<typeof orderCreateSchema>;
export type OrderCreate = z.output<typeof orderCreateSchema>;

/**
 * Query của `POST /orders`: `confirm=true` tạo đơn và xác nhận đã thu ngay (cần `payment`); vắng
 * hoặc `false` chỉ tạo đơn chờ. Giá trị khác bị từ chối ở trường `confirm`.
 */
export const orderCreateQuerySchema = z.object({
  confirm: z
    .enum(['true', 'false'], { error: 'confirm chỉ nhận true hoặc false.' })
    .optional()
    .transform((value) => value === 'true'),
});
export type OrderCreateQueryInput = z.input<typeof orderCreateQuerySchema>;
export type OrderCreateQuery = z.output<typeof orderCreateQuerySchema>;

/**
 * Body của `POST /orders/:id/void` (Story 2.11, FR-48, chỉ ADMIN): hủy giao dịch hoàn tất mới nhất
 * của khách, lý do bắt buộc.
 */
export const orderVoidSchema = z.object({ reason: reasonText('Nhập lý do hủy giao dịch.') });
export type OrderVoidInput = z.input<typeof orderVoidSchema>;
export type OrderVoid = z.output<typeof orderVoidSchema>;

/**
 * Một đơn như API trả về (tạo, hủy, xác nhận, hủy giao dịch, đơn kèm khách vừa tạo). Thời điểm là
 * ISO 8601 (UTC), null khi chưa có. Tiền là số nguyên VND. Các trường xác nhận (Story 2.9) là null
 * khi đơn chưa hoàn tất; các trường hủy giao dịch (Story 2.11) là null khi đơn chưa bị void (đơn
 * `VOIDED` giữ nguyên số phiếu thu và các trường đã thu). Không trả khóa ảnh biên lai hay ảnh chụp
 * khách trước khi xác nhận.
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
  /** Số tiền thực nhận (VND). */
  amountReceived: number | null;
  paymentMethod: PaymentMethod | null;
  /** Ngày nhận tiền (ISO UTC). */
  paidAt: string | null;
  /** Số phiếu thu `PT-YYYYMM-NNNN` (tháng giờ VN lúc xác nhận). */
  receiptNo: string | null;
  /** Hạn của khách ngay trước khi xác nhận; null khi khách chưa kích hoạt. */
  prevExpiresAt: string | null;
  /** Hạn của khách sau khi xác nhận (23:59:59 giờ VN). */
  newExpiresAt: string | null;
  confirmedById: string | null;
  /** Người được tính doanh số, hoa hồng (chốt lúc xác nhận). */
  creditedToId: string | null;
  /** % hoa hồng của người được tính doanh số, chốt lúc xác nhận. */
  commissionRate: number | null;
  /** Admin đã hủy giao dịch (void); null khi đơn chưa bị void. */
  voidedById: string | null;
  /** Thời điểm hủy giao dịch (ISO UTC). */
  voidedAt: string | null;
  /** Lý do hủy giao dịch. */
  voidReason: string | null;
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

/**
 * `GET /orders/:id/confirm-preview` (Story 2.9): tóm tắt của đơn chờ cho hộp xác nhận đã thu (UX mục
 * 1 nguyên tắc 1): khách, gói, tiền và hạn trước → sau nếu xác nhận ngay bây giờ (server tính).
 */
export interface OrderConfirmPreview {
  orderId: string;
  transferCode: string;
  type: OrderType;
  customer: { id: string; code: string; fullName: string };
  /** Tên gói của đơn; null khi đơn tự nhập thời hạn. */
  planName: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  listPrice: number;
  discountAmount: number;
  amountDue: number;
  /** Hạn hiện tại của khách (ISO UTC); null khi chưa kích hoạt. */
  prevExpiresAt: string | null;
  /** Hạn sau khi xác nhận ngay bây giờ: 23:59:59 giờ VN. */
  newExpiresAt: string;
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

/** Nhãn tiếng Việt của trạng thái đơn (Story 2.12: bảng Giao dịch, trang Đơn hàng, ô lọc). */
export const ORDER_STATUS_LABELS: Readonly<Record<OrderStatus, string>> = Object.freeze({
  PENDING: 'Chờ thanh toán',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  VOIDED: 'Đã hủy giao dịch',
});

/** Nhãn tiếng Việt của loại đơn. */
export const ORDER_TYPE_LABELS: Readonly<Record<OrderType, string>> = Object.freeze({
  NEW: 'Mua mới',
  RENEWAL: 'Gia hạn',
});

/** Mốc thời gian mà bộ lọc khoảng ngày của `GET /orders` so: ngày tạo đơn hoặc ngày nhận tiền. */
export const ORDER_DATE_FIELDS = ['createdAt', 'paidAt'] as const;
export type OrderDateField = (typeof ORDER_DATE_FIELDS)[number];

const calendarDate = z
  .string()
  .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' });

/**
 * Query của `GET /orders` (Story 2.12, FR-53), dùng chung cho bộ lọc trang Đơn hàng. Số trang nhận
 * chuỗi (query string) rồi đổi sang số. `from`, `to` là ngày theo giờ VN, tính cả hai đầu, so theo
 * `dateField` (mặc định ngày tạo; đơn chưa thu không khớp khi lọc theo ngày thu). `createdById` chỉ có
 * tác dụng với ADMIN (STAFF luôn chỉ thấy đơn của khách mình phụ trách). Khóa lạ bị bỏ.
 */
export const orderListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    status: z.enum(OrderStatus).optional(),
    planId: z.uuid().toLowerCase().optional(),
    createdById: z.uuid().toLowerCase().optional(),
    dateField: z.enum(ORDER_DATE_FIELDS).default('createdAt'),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.',
  });
export type OrderListQueryInput = z.input<typeof orderListQuerySchema>;
export type OrderListQuery = z.output<typeof orderListQuerySchema>;

/** Query của `GET /customers/:id/orders` (lịch sử giao dịch của một khách): chỉ phân trang. */
export const customerOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type CustomerOrdersQueryInput = z.input<typeof customerOrdersQuerySchema>;
export type CustomerOrdersQuery = z.output<typeof customerOrdersQuerySchema>;

/** Người tạo, người xác nhận của đơn (kể cả người dùng đã xóa mềm: lịch sử giữ tên). */
export interface OrderPerson {
  id: string;
  fullName: string;
}

/**
 * Một dòng của `GET /orders`, `GET /customers/:id/orders` và phản hồi của `GET /orders/:id` (Story
 * 2.12): `OrderItem` kèm khách, tên gói, người tạo, người xác nhận và cờ có ảnh biên lai (không trả
 * khóa ảnh). STAFF không nhận khóa `creditedToId`, `commissionRate` của đơn không tính doanh số cho
 * chính họ (FR-106).
 */
export interface OrderListItem extends Omit<OrderItem, 'creditedToId' | 'commissionRate'> {
  /** Vắng khi người gọi là STAFF và đơn không tính doanh số cho họ. */
  creditedToId?: string | null;
  /** Vắng khi người gọi là STAFF và đơn không tính doanh số cho họ. */
  commissionRate?: number | null;
  customer: { id: string; code: string; fullName: string };
  /** Tên gói của đơn; null khi đơn tự nhập thời hạn. */
  planName: string | null;
  /** null khi tài khoản người tạo đã bị xóa hẳn. */
  createdBy: OrderPerson | null;
  /** null khi đơn chưa xác nhận (hoặc tài khoản đã bị xóa hẳn). */
  confirmedBy: OrderPerson | null;
  hasReceiptImage: boolean;
}
