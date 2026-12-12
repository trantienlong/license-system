import { appVersionCreateSchema, appVersionUpdateSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { appVersionCreateSchema, appVersionUpdateSchema };

/** Body của `POST /app-versions`. */
export class AppVersionCreateDto extends createZodDto(appVersionCreateSchema) {}

/** Body của `PATCH /app-versions/:id` (khóa `version` bị bỏ như khóa lạ). */
export class AppVersionUpdateDto extends createZodDto(appVersionUpdateSchema) {}
