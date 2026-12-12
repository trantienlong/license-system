import { clientChangePasswordSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { clientChangePasswordSchema };

/** Body của `POST /api/client/auth/change-password`: `{ currentPassword?, newPassword }`. */
export class ClientChangePasswordDto extends createZodDto(clientChangePasswordSchema) {}
