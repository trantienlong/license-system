import {
  commissionQuerySchema,
  customerUsageQuerySchema,
  revenueQuerySchema,
  usageQuerySchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { commissionQuerySchema, customerUsageQuerySchema, revenueQuerySchema, usageQuerySchema };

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

/**
 * Query của `GET /stats/usage` (Story 6.5): `from`, `to` (ngày VN, bắt buộc), `planId` (gói hiện tại
 * của khách), `staffId` (người phụ trách, bỏ qua với STAFF), `format=xlsx`.
 */
export class UsageQueryDto extends createZodDto(usageQuerySchema) {}

/** Query của `GET /customers/:id/usage` (Story 6.5): `days` 30 (mặc định) hoặc 90. */
export class CustomerUsageQueryDto extends createZodDto(customerUsageQuerySchema) {}
