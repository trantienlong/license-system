import {
  discountCodeCreateSchema,
  discountCodeUpdateSchema,
  discountValidateSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { discountCodeCreateSchema, discountCodeUpdateSchema, discountValidateSchema };

/** Body của `POST /discount-codes`. */
export class DiscountCodeCreateDto extends createZodDto(discountCodeCreateSchema) {}

/** Body của `PATCH /discount-codes/:id`. */
export class DiscountCodeUpdateDto extends createZodDto(discountCodeUpdateSchema) {}

/** Body của `POST /discount-codes/validate`. */
export class DiscountValidateDto extends createZodDto(discountValidateSchema) {}
