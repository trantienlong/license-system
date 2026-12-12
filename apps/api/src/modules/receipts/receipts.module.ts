import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { ReceiptPdfRenderer } from './receipt-pdf';
import { ReceiptsService } from './receipts.service';

/**
 * Phiếu thu PDF (Story 2.13). Route nằm ở `OrdersController` (`GET /orders/:id/receipt.pdf`), nên
 * module không có controller. Thông tin công ty, logo đọc qua `SettingsService` của
 * `SettingsModule`; PrismaService, CustomerScopeService lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule],
  providers: [ReceiptsService, ReceiptPdfRenderer],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
