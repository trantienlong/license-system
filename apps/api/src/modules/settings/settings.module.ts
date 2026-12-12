import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { LicenseSignerModule } from '../license/license-signer.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { SmtpMailService } from './smtp-mail.service';

/**
 * Cấu hình hệ thống (`/api/admin/settings`). PrismaService, AuditService và `ENV` lấy từ các module
 * toàn cục; logo lưu qua `FileStorage` của `FilesModule`. `SmtpMailService` gửi email bằng cấu hình
 * SMTP đã lưu (email thử, quên mật khẩu web admin của Story 1.7). Khóa công khai license lấy từ
 * `LicenseSigner` của `LicenseSignerModule`.
 */
@Module({
  imports: [FilesModule, LicenseSignerModule],
  controllers: [SettingsController],
  providers: [SettingsService, SmtpMailService],
  exports: [SettingsService, SmtpMailService],
})
export class SettingsModule {}
