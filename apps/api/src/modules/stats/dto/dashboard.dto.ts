import { dashboardQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { dashboardQuerySchema };

/**
 * Query của `GET /stats/dashboard` (Story 6.2): `staffId` (lọc cả trang theo một nhân viên, bỏ qua với
 * STAFF; UUID về chữ thường), `format=xlsx` (file các thẻ số).
 */
export class DashboardQueryDto extends createZodDto(dashboardQuerySchema) {}
