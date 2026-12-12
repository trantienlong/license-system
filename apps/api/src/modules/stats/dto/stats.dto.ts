import { revenueQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { revenueQuerySchema };

/**
 * Query của `GET /stats/revenue` (Story 6.3): `from`, `to` (ngày VN, bắt buộc), `groupBy`, `planId`,
 * `staffId` (bỏ qua với STAFF), `format=xlsx`.
 */
export class RevenueQueryDto extends createZodDto(revenueQuerySchema) {}
