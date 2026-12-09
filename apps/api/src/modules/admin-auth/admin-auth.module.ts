import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { LoginAttemptsService } from './login-attempts.service';
import { PasswordResetService } from './password-reset.service';
import { RefreshTokensService } from './refresh-tokens.service';

/**
 * Đăng nhập web admin: login, refresh, logout, me, change-password, quên và đặt lại mật khẩu
 * (`/api/admin/auth`). Email đặt lại gửi qua `SmtpMailService` của `SettingsModule`.
 */
@Module({
  imports: [SettingsModule],
  controllers: [AdminAuthController],
  providers: [AdminAuthService, LoginAttemptsService, PasswordResetService, RefreshTokensService],
  // Story 1.10 (StaffModule) thu hồi refresh token khi tắt, xóa, reset mật khẩu nhân viên.
  exports: [RefreshTokensService],
})
export class AdminAuthModule {}
