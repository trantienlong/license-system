import { Module } from '@nestjs/common';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { AppVersionsModule } from '../app-versions/app-versions.module';
import { LicenseSignerModule } from '../license/license-signer.module';
import { SettingsModule } from '../settings/settings.module';
import { ClientAuthController } from './client-auth.controller';
import { ClientAuthService } from './client-auth.service';
import { ClientLoginAttempts } from './client-login-attempts';

/**
 * Đăng nhập phần mềm (Story 3.2), đổi mật khẩu và đăng xuất (Story 3.6). Ký envelope bằng
 * `LicenseSigner`, đọc `license` từ `SettingsService`, cấu hình phiên bản (khối `update`, Story 3.4)
 * từ `AppVersionsService`, thông báo đang hiệu lực (Story 3.5) từ `AnnouncementsService`.
 * `ClientLoginAttempts` là bộ đếm sai mật khẩu riêng của phần mềm (một instance cho cả module, không
 * dùng chung với `LoginAttemptsService` của web admin). `ClientSessionGuard` xác thực phiên của
 * change-password, logout; `AuditService` lấy từ `AuditModule` toàn cục.
 */
@Module({
  imports: [LicenseSignerModule, SettingsModule, AppVersionsModule, AnnouncementsModule],
  controllers: [ClientAuthController],
  providers: [ClientAuthService, ClientLoginAttempts, ClientSessionGuard],
})
export class ClientAuthModule {}
