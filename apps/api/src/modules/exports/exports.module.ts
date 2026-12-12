import { Module } from '@nestjs/common';
import { ExportService } from './export.service';

/**
 * Xuất Excel dùng chung (Story 6.1): `ExportService` ghi file `.xlsx` theo stream vào response. Các
 * module có danh sách (`CustomersModule`, `OrdersModule`, `AuditLogsModule`, `StaffModule`,
 * `NotificationsModule`, và các endpoint thống kê của Story 6.2–6.8) import module này. Không import
 * module nào khác (CLOCK lấy từ module toàn cục), nên không tạo vòng import.
 */
@Module({
  providers: [ExportService],
  exports: [ExportService],
})
export class ExportsModule {}
