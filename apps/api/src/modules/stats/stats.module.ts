import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { SettingsModule } from '../settings/settings.module';
import { CommissionService } from './commission.service';
import { DashboardCache } from './dashboard-cache';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { ExpiryController } from './expiry.controller';
import { ExpiryService } from './expiry.service';
import { CustomerStatsController } from './customer-stats.controller';
import { RevenueService } from './revenue.service';
import { StatsController } from './stats.controller';
import { UsageService } from './usage.service';

/**
 * Thống kê (`/api/admin/stats`, Epic 6). Story 6.3: doanh thu (`RevenueService`, export để Dashboard
 * của Story 6.2 dùng lại). Story 6.8: hoa hồng (`CommissionService`). Story 6.4: lịch hết hạn
 * (`ExpiryController`, `ExpiryService`; `warnDays` từ `SettingsService` của `SettingsModule`). Story
 * 6.5: sử dụng (`UsageService`), cả route của một khách (`CustomerStatsController`,
 * `/api/admin/customers/:id/usage`). Story 6.2: Dashboard (`DashboardController`, `DashboardService`
 * dùng lại `RevenueService`, `CommissionService`, `ExpiryService`; cache 60 giây `DashboardCache`).
 * Các story thống kê sau (6.6, 6.7) thêm service và route của mình vào module này. File Excel ghi
 * qua `ExportService` của `ExportsModule`; PrismaService, CustomerScopeService, CLOCK lấy từ module
 * toàn cục.
 */
@Module({
  imports: [ExportsModule, SettingsModule],
  controllers: [StatsController, ExpiryController, CustomerStatsController, DashboardController],
  providers: [
    RevenueService,
    CommissionService,
    ExpiryService,
    UsageService,
    DashboardService,
    DashboardCache,
  ],
  exports: [RevenueService],
})
export class StatsModule {}
