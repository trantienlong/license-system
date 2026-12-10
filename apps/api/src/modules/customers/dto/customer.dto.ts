import {
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerUpdateSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export {
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerUpdateSchema,
};

/** Body của `POST /customers`. */
export class CustomerCreateDto extends createZodDto(customerCreateSchema) {}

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
