import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

/**
 * Cấu hình hệ thống (`/api/admin/settings`). PrismaService, AuditService và `ENV` lấy từ các module
 * toàn cục; logo lưu qua `FileStorage` của `FilesModule`.
 */
@Module({
  imports: [FilesModule],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
