import { staffCreateSchema, staffListQuerySchema, staffUpdateSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { staffCreateSchema, staffListQuerySchema, staffUpdateSchema };

/** Body của `POST /staff`. */
export class StaffCreateDto extends createZodDto(staffCreateSchema) {}

/** Body của `PATCH /staff/:id`. */
export class StaffUpdateDto extends createZodDto(staffUpdateSchema) {}

/** Query của `GET /staff`. */
export class StaffListQueryDto extends createZodDto(staffListQuerySchema) {}
