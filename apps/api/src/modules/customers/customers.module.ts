import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { OrdersModule } from '../orders/orders.module';
import { SettingsModule } from '../settings/settings.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`). `warnDays`, `defaultMaxDevices` đọc qua `SettingsService` của
 * `SettingsModule`; nhật ký của khách đọc qua `AuditLogsService` của `AuditLogsModule`; đơn chờ khi
 * tạo khách "Chờ thanh toán" tạo qua `OrdersService` của `OrdersModule`; PrismaService,
 * CustomerScopeService, AuditService, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule, AuditLogsModule, OrdersModule],
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
