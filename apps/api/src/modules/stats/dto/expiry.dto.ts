import { expiringQuerySchema, expiryCalendarQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { expiringQuerySchema, expiryCalendarQuerySchema };

/**
 * Query của `GET /stats/expiry-calendar` (Story 6.4): `month` (`YYYY-MM`, bắt buộc), `staffId`
 * (người phụ trách, bỏ qua với STAFF).
 */
export class ExpiryCalendarQueryDto extends createZodDto(expiryCalendarQuerySchema) {}

/**
 * Query của `GET /stats/expiring` (Story 6.4): `range` (bắt buộc), `staffId` (người phụ trách, bỏ qua
 * với STAFF), `page`, `pageSize`, `format=xlsx`.
 */
export class ExpiringQueryDto extends createZodDto(expiringQuerySchema) {}
