import { customerCreateSchema, customerListQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { customerCreateSchema, customerListQuerySchema };

/** Body của `POST /customers`. */
export class CustomerCreateDto extends createZodDto(customerCreateSchema) {}

/** Query của `GET /customers`. */
export class CustomerListQueryDto extends createZodDto(customerListQuerySchema) {}
