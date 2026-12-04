import { Module } from '@nestjs/common';
import { SettingsService } from './settings.service';

/** Story 1.9 thêm controller `/settings/:group`. PrismaService lấy từ PrismaModule (global). */
@Module({
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
