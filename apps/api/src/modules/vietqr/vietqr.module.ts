import { Module } from '@nestjs/common';
import { BanksController } from './banks.controller';
import { VietQrController } from './vietqr.controller';
import { VietQrService } from './vietqr.service';

/**
 * VietQR (architecture mục 6.5): danh sách ngân hàng (Story 1.9), sinh chuỗi EMVCo và ảnh PNG
 * (`VietQrService`, Story 2.8), QR mẫu của trang Cấu hình. Export `VietQrService` để module đơn
 * hàng (QR của đơn) và Story 3.6 (QR gia hạn) dùng lại.
 */
@Module({
  controllers: [BanksController, VietQrController],
  providers: [VietQrService],
  exports: [VietQrService],
})
export class VietqrModule {}
