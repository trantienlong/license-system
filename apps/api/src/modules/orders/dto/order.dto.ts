import {
  orderCreateQuerySchema,
  orderCreateSchema,
  orderPaymentSchema,
  orderQuoteSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';
import { multipartBody } from '../../../common/validation/multipart';

export { orderCreateQuerySchema, orderCreateSchema, orderPaymentSchema, orderQuoteSchema };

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
