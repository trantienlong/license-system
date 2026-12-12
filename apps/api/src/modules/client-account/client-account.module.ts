import { Module } from '@nestjs/common';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { SettingsModule } from '../settings/settings.module';
import { VietqrModule } from '../vietqr/vietqr.module';
import { ClientAccountController } from './client-account.controller';
import { ClientAccountService } from './client-account.service';

/**
 * Client API cho màn hình phần mềm (Story 3.6): tài khoản, gia hạn (VietQR qua `VietQrService` của
 * `VietqrModule`), meta và logo công khai (`SettingsService`, `FileStorage` của Story 1.9).
 * `ClientSessionGuard` xác thực phiên của `account`, `renewal-info`.
 */
@Module({
  imports: [SettingsModule, VietqrModule],
  controllers: [ClientAccountController],
  providers: [ClientAccountService, ClientSessionGuard],
})
export class ClientAccountModule {}
