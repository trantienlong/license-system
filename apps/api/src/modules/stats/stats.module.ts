import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { SettingsModule } from '../settings/settings.module';
import { CommissionService } from './commission.service';
import { ExpiryController } from './expiry.controller';
import { ExpiryService } from './expiry.service';
import { RevenueService } from './revenue.service';
import { StatsController } from './stats.controller';

/**
 * Thống kê (`/api/admin/stats`, Epic 6). Story 6.3: doanh thu (`RevenueService`, export để Dashboard
 * của Story 6.2 dùng lại). Story 6.8: hoa hồng (`CommissionService`). Story 6.4: lịch hết hạn
 * (`ExpiryController`, `ExpiryService`; `warnDays` từ `SettingsService` của `SettingsModule`). Các
 * story thống kê sau (6.2, 6.5–6.7) thêm service và route của mình vào module này. File Excel ghi
 * qua `ExportService` của `ExportsModule`; PrismaService, CustomerScopeService, CLOCK lấy từ module
 * toàn cục.
 */
@Module({
  imports: [ExportsModule, SettingsModule],
  controllers: [StatsController, ExpiryController],
  providers: [RevenueService, CommissionService, ExpiryService],
  exports: [RevenueService],
})
export class StatsModule {}
