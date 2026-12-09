import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { SmtpMailService } from './smtp-mail.service';

/**
 * Cấu hình hệ thống (`/api/admin/settings`). PrismaService, AuditService và `ENV` lấy từ các module
 * toàn cục; logo lưu qua `FileStorage` của `FilesModule`. `SmtpMailService` gửi email bằng cấu hình
 * SMTP đã lưu (email thử, quên mật khẩu web admin của Story 1.7).
 */
@Module({
  imports: [FilesModule],
  controllers: [SettingsController],
  providers: [SettingsService, SmtpMailService],
  exports: [SettingsService, SmtpMailService],
})
export class SettingsModule {}
