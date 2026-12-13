import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { CommissionService } from './commission.service';
import { RevenueService } from './revenue.service';
import { StatsController } from './stats.controller';

/**
 * Thống kê (`/api/admin/stats`, Epic 6). Story 6.3: doanh thu (`RevenueService`, export để Dashboard
 * của Story 6.2 dùng lại). Story 6.8: hoa hồng (`CommissionService`). Các story thống kê sau (6.2,
 * 6.4–6.7) thêm service và route của mình vào module này. File Excel ghi qua `ExportService` của
 * `ExportsModule`; PrismaService, CustomerScopeService, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [ExportsModule],
  controllers: [StatsController],
  providers: [RevenueService, CommissionService],
  exports: [RevenueService],
})
export class StatsModule {}
