import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { ReceiptsModule } from '../receipts/receipts.module';
import { SettingsModule } from '../settings/settings.module';
import { VietqrModule } from '../vietqr/vietqr.module';
import { OrderListService } from './order-list.service';
import { OrderPaymentService } from './order-payment.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ReceiptImageService } from './receipt-image.service';
import { TransferCodeGenerator } from './transfer-code';

/**
 * Đơn hàng (`/api/admin/orders`). Tiền tố mã chuyển khoản và ngân hàng nhận đọc qua
 * `SettingsService` của `SettingsModule`; ảnh QR của đơn sinh bằng `VietQrService` của
 * `VietqrModule`; ảnh biên lai lưu qua `FileStorage` của `FilesModule`; phiếu thu PDF dựng bằng
 * `ReceiptsService` của `ReceiptsModule`; PrismaService, CustomerScopeService, AuditService, CLOCK
 * lấy từ module toàn cục. Export `OrdersService` và `ReceiptImageService` để tạo khách "Chờ thanh
 * toán" (Story 2.7) và "Kích hoạt ngay" (Story 2.9) tạo, xác nhận đơn bằng cùng các hàm; export
 * `OrderListService` cho lịch sử giao dịch của khách (`GET /customers/:id/orders`, Story 2.12).
 */
@Module({
  imports: [SettingsModule, VietqrModule, FilesModule, ReceiptsModule],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrderListService,
    OrderPaymentService,
    TransferCodeGenerator,
    ReceiptImageService,
  ],
  exports: [OrdersService, OrderListService, ReceiptImageService],
})
export class OrdersModule {}
