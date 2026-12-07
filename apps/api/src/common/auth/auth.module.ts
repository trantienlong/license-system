import { Global, Module } from '@nestjs/common';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { AccessTokenService } from './access-token.service';
import { AdminUserCache } from './admin-user.cache';
import { JwtAdminGuard } from './jwt-admin.guard';
import { RolesGuard } from './roles.guard';

/**
 * Xác thực web admin dùng chung (architecture mục 4, `common/auth`). Toàn cục để mọi module gắn
 * `@UseGuards(JwtAdminGuard, RolesGuard)` mà không phải import, và dùng chung một `AdminUserCache`.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ENV],
      useFactory: (env: Env): JwtModuleOptions => ({
        secret: env.JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  providers: [AccessTokenService, AdminUserCache, JwtAdminGuard, RolesGuard],
  exports: [AccessTokenService, AdminUserCache, JwtAdminGuard, RolesGuard],
})
export class AuthModule {}
