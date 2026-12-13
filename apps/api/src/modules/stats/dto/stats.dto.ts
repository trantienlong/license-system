import { commissionQuerySchema, revenueQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { commissionQuerySchema, revenueQuerySchema };

/**
 * Query của `GET /stats/revenue` (Story 6.3): `from`, `to` (ngày VN, bắt buộc), `groupBy`, `planId`,
 * `staffId` (bỏ qua với STAFF), `format=xlsx`.
 */
export class RevenueQueryDto extends createZodDto(revenueQuerySchema) {}

/**
 * Query của `GET /stats/commission` (Story 6.8): `from`, `to` (ngày VN, bắt buộc), `staffId` (người
 * được tính doanh số, bỏ qua với STAFF), `format=xlsx`.
 */
export class CommissionQueryDto extends createZodDto(commissionQuerySchema) {}
