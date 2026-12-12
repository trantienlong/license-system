import { Module } from '@nestjs/common';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { AppVersionsModule } from '../app-versions/app-versions.module';
import { SettingsModule } from '../settings/settings.module';
import { ClientRateLimitGuard } from './client-rate-limit.guard';
import { ClientRateLimiter } from './client-rate-limiter';
import { LicenseController } from './license.controller';
import { LicenseSignerModule } from './license-signer.module';
import { LicenseService } from './license.service';

/**
 * Client API kiểm tra license (Story 3.3): check, heartbeat. Ký envelope bằng `LicenseSigner`,
 * đọc `license` từ `SettingsService`, cấu hình phiên bản (khối `update`, Story 3.4) từ
 * `AppVersionsService`, thông báo đang hiệu lực (Story 3.5) từ `AnnouncementsService`.
 * `ClientRateLimiter` là một instance cho cả module (bộ đếm trong bộ nhớ). Story 3.2 dùng lại
 * `ClientSessionGuard`, `buildLicensePayload`.
 */
@Module({
  imports: [LicenseSignerModule, SettingsModule, AppVersionsModule, AnnouncementsModule],
  controllers: [LicenseController],
  providers: [LicenseService, ClientRateLimiter, ClientSessionGuard, ClientRateLimitGuard],
})
export class LicenseModule {}
