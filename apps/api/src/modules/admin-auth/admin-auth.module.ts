import { Module } from '@nestjs/common';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { LoginAttemptsService } from './login-attempts.service';
import { RefreshTokensService } from './refresh-tokens.service';

/** Đăng nhập web admin: login, refresh, logout, me, change-password (`/api/admin/auth`). */
@Module({
  controllers: [AdminAuthController],
  providers: [AdminAuthService, LoginAttemptsService, RefreshTokensService],
})
export class AdminAuthModule {}
