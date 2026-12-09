import { adminResetPasswordSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { adminResetPasswordSchema };

/** Body của `POST /api/admin/auth/reset-password`. */
export class AdminResetPasswordDto extends createZodDto(adminResetPasswordSchema) {}
