import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { ExportsModule } from '../exports/exports.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersModule } from '../orders/orders.module';
import { SettingsModule } from '../settings/settings.module';
import { CustomerDevicesController } from './customer-devices.controller';
import { CustomerDevicesService } from './customer-devices.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`). `warnDays`, `defaultMaxDevices` đọc qua `SettingsService` của
 * `SettingsModule`; nhật ký của khách đọc qua `AuditLogsService` của `AuditLogsModule`; đơn khi tạo
 * khách "Chờ thanh toán" / "Kích hoạt ngay" tạo và xác nhận qua `OrdersService`, ảnh biên lai qua
 * `ReceiptImageService`, lịch sử giao dịch đọc qua `OrderListService` của `OrdersModule`; thông
 * báo của lần xác nhận "Kích hoạt ngay" đẩy realtime qua `NotificationsService` của
 * `NotificationsModule` (Story 5.1); thiết bị và phiên phần mềm của khách (Story 3.7) ở
 * `CustomerDevicesController` / `CustomerDevicesService`; file Excel (`format=xlsx`, Story 6.1) ghi qua
 * `ExportService` của `ExportsModule`; PrismaService, CustomerScopeService, AuditService, CLOCK lấy từ
 * module toàn cục.
 */
@Module({
  imports: [SettingsModule, AuditLogsModule, OrdersModule, NotificationsModule, ExportsModule],
  controllers: [CustomersController, CustomerDevicesController],
  providers: [CustomersService, CustomerDevicesService],
})
export class CustomersModule {}
