import {
  customerOrdersQuerySchema,
  orderCreateQuerySchema,
  orderCreateSchema,
  orderListQuerySchema,
  orderPaymentSchema,
  orderQuoteSchema,
  orderVoidSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { multipartBody } from '../../../common/validation/multipart';

export {
  customerOrdersQuerySchema,
  orderCreateQuerySchema,
  orderCreateSchema,
  orderListQuerySchema,
  orderPaymentSchema,
  orderQuoteSchema,
  orderVoidSchema,
};

/** Body của `POST /orders/quote`. */
export class OrderQuoteDto extends createZodDto(orderQuoteSchema) {}

/**
 * Body của `POST /orders`: JSON, hoặc multipart khi Gia hạn nhanh kèm ảnh biên lai (object lồng
 * dạng `payment[amountReceived]`; số nguyên gửi dạng chuỗi).
 */
export class OrderCreateDto extends createZodDto(
  multipartBody(orderCreateSchema, ['durationValue', 'listPrice', 'payment.amountReceived']),
) {}

/** Query của `POST /orders`: `confirm=true` tạo và xác nhận đã thu ngay. */
export class OrderCreateQueryDto extends createZodDto(orderCreateQuerySchema) {}

/**
 * Body của `POST /orders/:id/confirm`: JSON hoặc multipart (`amountReceived`, `paidAt?`,
 * `paymentMethod`; ảnh ở field file `receiptImage`).
 */
export class OrderConfirmDto extends createZodDto(
  multipartBody(orderPaymentSchema, ['amountReceived']),
) {}

/**
 * Body của `POST /orders/:id/void` (chỉ ADMIN). Không có body thì coi như `{}` (lỗi ở `reason`).
 */
export class OrderVoidDto extends createZodDto(
  z.preprocess((body) => body ?? {}, orderVoidSchema),
) {}

/** Query của `GET /orders` (Story 2.12): phân trang, trạng thái, gói, người tạo, khoảng ngày. */
export class OrderListQueryDto extends createZodDto(orderListQuerySchema) {}

/** Query của `GET /customers/:id/orders` (Story 2.12): phân trang. */
export class CustomerOrdersQueryDto extends createZodDto(customerOrdersQuerySchema) {}
