import { Module } from '@nestjs/common';
import { AnnouncementsController } from './announcements.controller';
import { AnnouncementsService } from './announcements.service';

/**
 * Thông báo app (`/api/admin/announcements`, Story 3.5). Export service để envelope của login,
 * check, heartbeat lấy thông báo đang hiệu lực (`activeFor`). PrismaService, AuditService,
 * CustomerScopeService, CLOCK lấy từ module toàn cục.
 */
@Module({
  controllers: [AnnouncementsController],
  providers: [AnnouncementsService],
  exports: [AnnouncementsService],
})
export class AnnouncementsModule {}
