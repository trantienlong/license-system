import { orderCreateSchema, orderQuoteSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { orderCreateSchema, orderQuoteSchema };

/** Body của `POST /orders/quote`. */
export class OrderQuoteDto extends createZodDto(orderQuoteSchema) {}

/** Body của `POST /orders`. */
export class OrderCreateDto extends createZodDto(orderCreateSchema) {}
