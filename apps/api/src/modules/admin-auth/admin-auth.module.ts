import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { LoginAttemptsService } from './login-attempts.service';
import { PasswordResetService } from './password-reset.service';
import { RefreshTokensService } from './refresh-tokens.service';
import { TokenCleanupCron } from './token-cleanup.cron';

/**
 * Đăng nhập web admin: login, refresh, logout, me, change-password, quên và đặt lại mật khẩu
 * (`/api/admin/auth`). Email đặt lại gửi qua `SmtpMailService` của `SettingsModule`. `TokenCleanupCron`
 * (Story 5.1) dọn refresh token và token đặt lại mật khẩu hết hạn lúc 03:00 giờ VN hằng ngày.
 */
@Module({
  imports: [SettingsModule],
  controllers: [AdminAuthController],
  providers: [
    AdminAuthService,
    LoginAttemptsService,
    PasswordResetService,
    RefreshTokensService,
    TokenCleanupCron,
  ],
  // Story 1.10 (StaffModule) thu hồi refresh token khi tắt, xóa, reset mật khẩu nhân viên.
  exports: [RefreshTokensService],
})
export class AdminAuthModule {}
