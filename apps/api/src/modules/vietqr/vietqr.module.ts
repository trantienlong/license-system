import { Module } from '@nestjs/common';
import { BanksController } from './banks.controller';

/** VietQR (architecture mục 6.5). Story này có danh sách ngân hàng; Story 2.8 thêm sinh mã QR. */
@Module({
  controllers: [BanksController],
})
export class VietqrModule {}
