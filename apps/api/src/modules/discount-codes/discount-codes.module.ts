import { Module } from '@nestjs/common';
import { DiscountCodesController } from './discount-codes.controller';
import { DiscountCodesService } from './discount-codes.service';

/**
 * Mã giảm giá (`/api/admin/discount-codes`): ADMIN quản lý, mọi người đã đăng nhập kiểm tra mã.
 * Export service để luồng tạo đơn (Story 2.7) dùng lại. PrismaService, AuditService, CLOCK lấy từ
 * module toàn cục.
 */
@Module({
  controllers: [DiscountCodesController],
  providers: [DiscountCodesService],
  exports: [DiscountCodesService],
})
export class DiscountCodesModule {}
