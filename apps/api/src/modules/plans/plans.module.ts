import { Module } from '@nestjs/common';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

/**
 * Gói dịch vụ và bảng giá (`/api/admin/plans`): mọi người đã đăng nhập đọc, chỉ ADMIN ghi.
 * PrismaService, AuditService, CLOCK lấy từ module toàn cục.
 */
@Module({
  controllers: [PlansController],
  providers: [PlansService],
})
export class PlansModule {}
