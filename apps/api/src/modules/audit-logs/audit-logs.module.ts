import { Module } from '@nestjs/common';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';

/**
 * Nhật ký thao tác, phần đọc (`/api/admin/audit-logs`). Phần ghi là `AuditService` (`common/audit`).
 * Export `AuditLogsService` cho nhật ký của một khách (`GET /customers/:id/audit`, `CustomersModule`).
 */
@Module({
  controllers: [AuditLogsController],
  providers: [AuditLogsService],
  exports: [AuditLogsService],
})
export class AuditLogsModule {}
