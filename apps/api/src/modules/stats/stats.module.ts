import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { AccountsService } from './accounts.service';
import { CustomerStatsController } from './customer-stats.controller';
import { LoginsService } from './logins.service';
import { RevenueService } from './revenue.service';
import { StatsController } from './stats.controller';
import { UsageService } from './usage.service';

/**
 * Thống kê (`/api/admin/stats`, Epic 6). Story 6.3: doanh thu (`RevenueService`, export để Dashboard
 * của Story 6.2 dùng lại). Story 6.5: sử dụng (`UsageService`), cả route của một khách
 * (`CustomerStatsController`, `/api/admin/customers/:id/usage`). Story 6.6: đăng nhập
 * (`LoginsService`, `/stats/logins` và `/customers/:id/logins`). Story 6.7: theo tài khoản
 * (`AccountsService`, `/stats/accounts`). Các story thống kê sau (6.2, 6.4, 6.8) thêm service và
 * route của mình vào module này. File Excel ghi qua `ExportService` của
 * `ExportsModule`; PrismaService, CustomerScopeService, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [ExportsModule],
  controllers: [StatsController, CustomerStatsController],
  providers: [RevenueService, UsageService, LoginsService, AccountsService],
  exports: [RevenueService],
})
export class StatsModule {}
