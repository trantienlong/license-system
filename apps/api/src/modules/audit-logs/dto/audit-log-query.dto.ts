import { auditLogQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { auditLogQuerySchema };

export class AuditLogQueryDto extends createZodDto(auditLogQuerySchema) {}
