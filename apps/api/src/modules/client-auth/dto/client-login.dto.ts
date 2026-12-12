import { clientLoginSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { clientLoginSchema };

/**
 * Body của `POST /api/client/auth/login`:
 * `{ username, password, fingerprint, deviceName, os, appVersion, nonce }`.
 */
export class ClientLoginDto extends createZodDto(clientLoginSchema) {}
