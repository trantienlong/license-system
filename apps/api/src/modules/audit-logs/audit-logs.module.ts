import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';

/**
 * Nhật ký thao tác, phần đọc (`/api/admin/audit-logs`). Phần ghi là `AuditService` (`common/audit`).
 * Export `AuditLogsService` cho nhật ký của một khách (`GET /customers/:id/audit`, `CustomersModule`).
 * File Excel (`format=xlsx`, Story 6.1) ghi qua `ExportService` của `ExportsModule`.
 */
@Module({
  imports: [ExportsModule],
  controllers: [AuditLogsController],
  providers: [AuditLogsService],
  exports: [AuditLogsService],
})
export class AuditLogsModule {}
