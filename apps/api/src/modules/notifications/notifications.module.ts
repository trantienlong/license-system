import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { SettingsModule } from '../settings/settings.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsCron } from './notifications.cron';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

/**
 * Thông báo web admin: API `/api/admin/notifications*`, gateway Socket.IO `/ws` (Story 5.2) và tác
 * vụ định kỳ tạo thông báo `NotificationsCron` (Story 5.1). Cron và `login-summary` (Story 5.3) đọc
 * `warnDays` qua `SettingsService` của `SettingsModule`. Export service (đường ghi và đẩy realtime, dùng bởi xác nhận đơn) và gateway
 * (`StaffModule` ngắt socket khi tắt / xóa nhân viên). Chỉ import `SettingsModule` (module này chỉ kéo
 * `FilesModule`, `LicenseSignerModule`), không import module nghiệp vụ nào khác, để `OrdersModule`,
 * `CustomersModule`, `StaffModule` import được mà không vòng; `ExportsModule` (file Excel của danh
 * sách, Story 6.1) không import module nào. PrismaService, AccessTokenService, AdminUserCache,
 * CustomerScopeService, CLOCK, ENV lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule, ExportsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsGateway, NotificationsCron],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
