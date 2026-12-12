import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { AppVersionsController } from './app-versions.controller';
import { AppVersionsService } from './app-versions.service';

/**
 * Phiên bản app (Story 3.4): `/api/admin/app-versions` (ADMIN). Đọc cấu hình `app` qua
 * `SettingsService`. Export service để check, heartbeat và login xây khối `update` của envelope
 * (`updateConfig`). PrismaService, AuditService lấy từ module toàn cục.
 */
@Module({
  imports: [SettingsModule],
  controllers: [AppVersionsController],
  providers: [AppVersionsService],
  exports: [AppVersionsService],
})
export class AppVersionsModule {}
