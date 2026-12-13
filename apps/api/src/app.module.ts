import './common/validation/zod-locale';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuditModule } from './common/audit/audit.module';
import { AuthModule } from './common/auth/auth.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingModule } from './common/logging/logging.module';
import { CustomerScopeModule } from './common/scope/customer-scope.module';
import { IpThrottlerGuard } from './common/throttle/ip-throttler.guard';
import { ClockModule } from './common/time/clock';
import { ConfigModule } from './config/config.module';
import { AdminAuthModule } from './modules/admin-auth/admin-auth.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { AppVersionsModule } from './modules/app-versions/app-versions.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { ClientAccountModule } from './modules/client-account/client-account.module';
import { ClientAuthModule } from './modules/client-auth/client-auth.module';
import { CustomersModule } from './modules/customers/customers.module';
import { DiscountCodesModule } from './modules/discount-codes/discount-codes.module';
import { HealthModule } from './modules/health/health.module';
import { LicenseModule } from './modules/license/license.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PlansModule } from './modules/plans/plans.module';
import { SettingsModule } from './modules/settings/settings.module';
import { StaffModule } from './modules/staff/staff.module';
import { StatsModule } from './modules/stats/stats.module';
import { TrashModule } from './modules/trash/trash.module';
import { VietqrModule } from './modules/vietqr/vietqr.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    LoggingModule,
    // Mặc định 300 request / phút / IP (architecture mục 11). Khóa tạm khi đăng nhập sai không
    // dùng throttler mà nằm ở LoginAttemptsService (modules/admin-auth).
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] }),
    // Tác vụ định kỳ (Story 5.1): `NotificationsCron` mỗi giờ, `TokenCleanupCron` 03:00 giờ VN. Bật /
    // tắt bằng `CRON_ENABLED` (handler kiểm), job dừng khi app đóng.
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    AuditModule,
    CustomerScopeModule,
    HealthModule,
    SettingsModule,
    AdminAuthModule,
    AuditLogsModule,
    StaffModule,
    PlansModule,
    CustomersModule,
    DiscountCodesModule,
    OrdersModule,
    VietqrModule,
    AppVersionsModule,
    AnnouncementsModule,
    LicenseModule,
    ClientAuthModule,
    NotificationsModule,
    ClientAccountModule,
    TrashModule,
    StatsModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: IpThrottlerGuard },
  ],
})
export class AppModule {}
