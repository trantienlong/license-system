import { Module } from '@nestjs/common';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { AppVersionsModule } from '../app-versions/app-versions.module';
import { LicenseSignerModule } from '../license/license-signer.module';
import { SettingsModule } from '../settings/settings.module';
import { ClientAuthController } from './client-auth.controller';
import { ClientAuthService } from './client-auth.service';
import { ClientLoginAttempts } from './client-login-attempts';

/**
 * Đăng nhập phần mềm (Story 3.2). Ký envelope bằng `LicenseSigner`, đọc `license` từ
 * `SettingsService`, cấu hình phiên bản (khối `update`, Story 3.4) từ `AppVersionsService`, thông
 * báo đang hiệu lực (Story 3.5) từ `AnnouncementsService`. `ClientLoginAttempts` là bộ đếm sai mật
 * khẩu riêng của phần mềm (một instance cho cả module, không dùng chung với `LoginAttemptsService`
 * của web admin). Story 3.6 thêm logout, change-password vào module này.
 */
@Module({
  imports: [LicenseSignerModule, SettingsModule, AppVersionsModule, AnnouncementsModule],
  controllers: [ClientAuthController],
  providers: [ClientAuthService, ClientLoginAttempts],
})
export class ClientAuthModule {}
