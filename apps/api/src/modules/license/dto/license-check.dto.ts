import { licenseCheckSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { licenseCheckSchema };

/** Body của `POST /api/client/license/check` và `/heartbeat`: `{ nonce }`. */
export class LicenseCheckDto extends createZodDto(licenseCheckSchema) {}
