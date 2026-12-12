import { Module } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { loadLicenseSigningKey } from './license-key';
import { LicenseSigner } from './license-signer';

/**
 * `LicenseSigner` với khóa `LICENSE_PRIVATE_KEY_PATH` / `LICENSE_ACTIVE_KID`. Module riêng, chỉ phụ
 * thuộc `ENV`: `SettingsModule` (khóa công khai) và module license của Story 3.2, 3.3 (ký envelope,
 * đọc `SettingsService`) cùng import nó mà không thành import vòng.
 */
@Module({
  providers: [
    {
      provide: LicenseSigner,
      inject: [ENV],
      useFactory: (env: Env) =>
        new LicenseSigner(
          loadLicenseSigningKey(env.LICENSE_PRIVATE_KEY_PATH, env.LICENSE_ACTIVE_KID),
        ),
    },
  ],
  exports: [LicenseSigner],
})
export class LicenseSignerModule {}
