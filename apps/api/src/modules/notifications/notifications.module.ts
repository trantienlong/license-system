import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

/**
 * Thông báo web admin (Story 5.2): API `/api/admin/notifications*`, gateway Socket.IO `/ws`.
 * Export service (đường ghi và đẩy realtime cho Story 5.1) và gateway (`StaffModule` ngắt socket khi
 * tắt / xóa nhân viên). Không import module nghiệp vụ nào, để module khác import được mà không vòng.
 * PrismaService, AccessTokenService, AdminUserCache, CustomerScopeService, CLOCK lấy từ module toàn cục.
 */
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsGateway],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
