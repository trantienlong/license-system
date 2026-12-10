import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { TransferCodeGenerator } from './transfer-code';

/**
 * Đơn hàng (`/api/admin/orders`). Tiền tố mã chuyển khoản đọc qua `SettingsService` của
 * `SettingsModule`; PrismaService, CustomerScopeService, AuditService, CLOCK lấy từ module toàn cục.
 * Export `OrdersService` để tạo khách "Chờ thanh toán" (Story 2.7) và RenewModal (Story 2.9) tạo đơn
 * bằng cùng một hàm.
 */
@Module({
  imports: [SettingsModule],
  controllers: [OrdersController],
  providers: [OrdersService, TransferCodeGenerator],
  exports: [OrdersService],
})
export class OrdersModule {}
