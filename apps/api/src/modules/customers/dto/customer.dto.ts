import {
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerUpdateSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { multipartBody } from '../../../common/validation/multipart';

export {
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerUpdateSchema,
};

/**
 * Body của `POST /customers`: JSON, hoặc multipart khi "Kích hoạt ngay" kèm ảnh biên lai (object
 * lồng dạng `order[planId]`, `payment[amountReceived]`; số nguyên gửi dạng chuỗi).
 */
export class CustomerCreateDto extends createZodDto(
  multipartBody(customerCreateSchema, [
    'maxDevices',
    'order.durationValue',
    'order.listPrice',
    'payment.amountReceived',
  ]),
) {}

/** Query của `GET /customers`. */
export class CustomerListQueryDto extends createZodDto(customerListQuerySchema) {}

/** Body của `PATCH /customers/:id`: khóa ngoài sáu trường sửa được thì 400. */
export class CustomerUpdateDto extends createZodDto(customerUpdateSchema) {}

/**
 * Body của `POST /customers/:id/lock`. Request không có body (`req.body` là `undefined`) được coi
 * như `{}`, để lỗi chỉ đúng ô `reason` thay vì cả body.
 */
export class CustomerLockDto extends createZodDto(
  z.preprocess((body) => body ?? {}, customerLockSchema),
) {}

/** Query của `GET /customers/:id/audit`. */
export class CustomerAuditQueryDto extends createZodDto(customerAuditQuerySchema) {}
