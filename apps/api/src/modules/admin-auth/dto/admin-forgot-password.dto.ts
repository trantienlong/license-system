import { adminForgotPasswordSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { adminForgotPasswordSchema };

/** Body của `POST /api/admin/auth/forgot-password`. */
export class AdminForgotPasswordDto extends createZodDto(adminForgotPasswordSchema) {}
