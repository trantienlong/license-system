import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { ExportsModule } from '../exports/exports.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

/**
 * Quản lý nhân viên (`/api/admin/staff`, chỉ ADMIN). Thu hồi refresh token qua `RefreshTokensService`
 * của `AdminAuthModule`; ngắt socket của nhân viên bị tắt / xóa qua `NotificationsGateway` của
 * `NotificationsModule`; file Excel (`format=xlsx`, Story 6.1) ghi qua `ExportService` của
 * `ExportsModule`; PrismaService, AuditService, AdminUserCache, CLOCK lấy từ module toàn cục.
 */
@Module({
  imports: [AdminAuthModule, NotificationsModule, ExportsModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
