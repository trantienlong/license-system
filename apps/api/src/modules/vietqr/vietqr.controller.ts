import { Controller, Get, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { AdminRole } from '@license-system/shared';
import type { Response } from 'express';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { VietQrPreviewQueryDto } from './dto/vietqr.dto';
import { VietQrService } from './vietqr.service';

/**
 * `/api/admin/vietqr` (chỉ ADMIN): QR mẫu cho khối xem trước ở Card Ngân hàng của trang Cấu hình
 * (Story 1.9 TCCN 4, Story 2.8). Chỉ đọc: không lưu, không ghi nhật ký.
 */
@Controller('admin/vietqr')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class VietQrController {
  constructor(private readonly vietQr: VietQrService) {}

  /**
   * QR mẫu `VIETQR_PREVIEW_AMOUNT` ₫, nội dung `VIETQR_PREVIEW_CONTENT`, tới `bin` + `accountNo` của
   * query (chưa lưu). BIN không có trong danh sách ngân hàng thì 400 ở `bin`, như `PUT /settings/bank`.
   * Không cache: ảnh theo giá trị đang nhập.
   */
  @Get('preview.png')
  async preview(
    @Query() query: VietQrPreviewQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const png = await this.vietQr.previewPng(query);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(png, { type: 'image/png', length: png.length });
  }
}
