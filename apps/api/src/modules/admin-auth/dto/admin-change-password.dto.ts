import { adminChangePasswordSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { adminChangePasswordSchema };

export class AdminChangePasswordDto extends createZodDto(adminChangePasswordSchema) {}
