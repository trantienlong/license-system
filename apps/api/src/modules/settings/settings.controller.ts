import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  type AdminMe,
  AdminRole,
  type AppSettings,
  type BankSettings,
  type CompanySettings,
  ErrorCode,
  LOGO_MAX_BYTES,
  LOGO_REQUIRED_MESSAGE,
  type LicensePublicKey,
  type LicenseSettings,
  type PublicSettings,
  type SmtpSettings,
} from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AppException } from '../../common/errors/app.exception';
import { uploadLimits } from '../../common/validation/multipart';
import type { MemoryFile } from '../files/uploaded-file';
import { LicenseSigner } from '../license/license-signer';
import {
  AppSettingsDto,
  BankSettingsDto,
  CompanySettingsDto,
  LicenseSettingsDto,
  SmtpSettingsDto,
  SmtpTestDto,
} from './dto/settings.dto';
import { SettingsService } from './settings.service';
import { SmtpMailService } from './smtp-mail.service';

/**
 * Cấu hình hệ thống (`/api/admin/settings`, ADMIN; riêng `GET public` cho mọi người đã đăng nhập).
 * Route tĩnh theo từng nhóm: nhóm lạ không có route nên trả 404. Nhóm `app` (bản mới nhất, bản tối
 * thiểu; Story 3.4) có route riêng cho trang Phiên bản app, không nằm trong trang Cấu hình.
 */
@Controller('admin/settings')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly mail: SmtpMailService,
    private readonly signer: LicenseSigner,
  ) {}

  @Get('public')
  @Roles(AdminRole.ADMIN, AdminRole.STAFF)
  getPublic(): Promise<PublicSettings> {
    return this.settings.getPublic();
  }

  @Get('company')
  getCompany(): Promise<CompanySettings> {
    return this.settings.view('company');
  }

  @Put('company')
  updateCompany(
    @Body() body: CompanySettingsDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CompanySettings> {
    return this.settings.updateCompany(body, me.id);
  }

  /** Multipart, field `file`: PNG / JPEG tối đa `LOGO_MAX_BYTES` (lớn hơn thì 413). */
  @Post('company/logo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: uploadLimits(LOGO_MAX_BYTES) }))
  uploadCompanyLogo(
    @UploadedFile() file: MemoryFile | undefined,
    @CurrentUser() me: AdminMe,
  ): Promise<CompanySettings> {
    if (!file) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
        fields: [{ field: 'file', message: LOGO_REQUIRED_MESSAGE }],
      });
    }
    return this.settings.setCompanyLogo(file.buffer, me.id);
  }

  /** Ảnh logo đang dùng (để trang Cấu hình xem trước). Chưa có logo thì 404. */
  @Get('company/logo')
  async getCompanyLogo(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const logo = await this.settings.readCompanyLogo();
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(logo.data, { type: logo.contentType, length: logo.data.length });
  }

  @Get('bank')
  getBank(): Promise<BankSettings> {
    return this.settings.view('bank');
  }

  @Put('bank')
  updateBank(@Body() body: BankSettingsDto, @CurrentUser() me: AdminMe): Promise<BankSettings> {
    return this.settings.updateBank(body, me.id);
  }

  @Get('license')
  getLicense(): Promise<LicenseSettings> {
    return this.settings.view('license');
  }

  @Put('license')
  updateLicense(
    @Body() body: LicenseSettingsDto,
    @CurrentUser() me: AdminMe,
  ): Promise<LicenseSettings> {
    return this.settings.updateLicense(body, me.id);
  }

  /** Bản mới nhất, bản tối thiểu đang chọn (Story 3.4); null = chưa chọn. */
  @Get('app')
  getApp(): Promise<AppSettings> {
    return this.settings.viewApp();
  }

  /**
   * Thay cả nhóm `app`: mỗi khóa null hoặc một phiên bản có trong danh sách; bản tối thiểu cần bản
   * mới nhất và không mới hơn nó. Sai thì 400 `VALIDATION_ERROR` ở đúng trường, cấu hình không đổi.
   */
  @Put('app')
  updateApp(@Body() body: AppSettingsDto, @CurrentUser() me: AdminMe): Promise<AppSettings> {
    return this.settings.updateApp(body, me.id);
  }

  /**
   * Khóa công khai Ed25519 đang ký license (`kid` của `LICENSE_ACTIVE_KID`), dạng base64 32 byte thô
   * để nhúng vào phần mềm (FR-134). Không bao giờ trả khóa bí mật. Chỉ đọc nên không ghi nhật ký.
   */
  @Get('public-key')
  getPublicKey(): LicensePublicKey {
    return this.signer.publicKey();
  }

  @Get('smtp')
  getSmtp(): Promise<SmtpSettings> {
    return this.settings.view('smtp');
  }

  @Put('smtp')
  updateSmtp(@Body() body: SmtpSettingsDto, @CurrentUser() me: AdminMe): Promise<SmtpSettings> {
    return this.settings.updateSmtp(body, me.id);
  }

  /**
   * Gửi email thử tới `to` bằng cấu hình SMTP đã lưu. Không đổi dữ liệu nên không ghi nhật ký.
   * Chưa cấu hình: 400 `SMTP_NOT_CONFIGURED`; gửi lỗi: 502 `SMTP_SEND_FAILED`.
   */
  @Post('smtp/test')
  @HttpCode(HttpStatus.NO_CONTENT)
  sendSmtpTest(@Body() body: SmtpTestDto): Promise<void> {
    return this.mail.sendTest(body.to);
  }
}
