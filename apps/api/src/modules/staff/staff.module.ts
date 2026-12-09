import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

/**
 * Quản lý nhân viên (`/api/admin/staff`, chỉ ADMIN). Thu hồi refresh token qua `RefreshTokensService`
 * của `AdminAuthModule`; PrismaService, AuditService, AdminUserCache, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [AdminAuthModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
