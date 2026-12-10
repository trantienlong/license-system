import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`). `warnDays`, `defaultMaxDevices` đọc qua `SettingsService` của
 * `SettingsModule`; PrismaService, CustomerScopeService, AuditService, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule],
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
