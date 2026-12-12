import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { OrdersModule } from '../orders/orders.module';
import { SettingsModule } from '../settings/settings.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`). `warnDays`, `defaultMaxDevices` đọc qua `SettingsService` của
 * `SettingsModule`; nhật ký của khách đọc qua `AuditLogsService` của `AuditLogsModule`; đơn khi tạo
 * khách "Chờ thanh toán" / "Kích hoạt ngay" tạo và xác nhận qua `OrdersService`, ảnh biên lai qua
 * `ReceiptImageService`, lịch sử giao dịch đọc qua `OrderListService` của `OrdersModule`;
 * PrismaService, CustomerScopeService, AuditService, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule, AuditLogsModule, OrdersModule],
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
