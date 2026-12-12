import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { VietqrModule } from '../vietqr/vietqr.module';
import { OrderPaymentService } from './order-payment.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { TransferCodeGenerator } from './transfer-code';

/**
 * Đơn hàng (`/api/admin/orders`). Tiền tố mã chuyển khoản và ngân hàng nhận đọc qua
 * `SettingsService` của `SettingsModule`; ảnh QR của đơn sinh bằng `VietQrService` của
 * `VietqrModule`; PrismaService, CustomerScopeService, AuditService, CLOCK lấy từ module toàn cục.
 * Export `OrdersService` để tạo khách "Chờ thanh toán" (Story 2.7) và RenewModal (Story 2.9) tạo đơn
 * bằng cùng một hàm.
 */
@Module({
  imports: [SettingsModule, VietqrModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderPaymentService, TransferCodeGenerator],
  exports: [OrdersService],
})
export class OrdersModule {}
