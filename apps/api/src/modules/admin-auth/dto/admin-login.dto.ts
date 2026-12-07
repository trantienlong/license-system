import { adminLoginSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { adminLoginSchema };

export class AdminLoginDto extends createZodDto(adminLoginSchema) {}
