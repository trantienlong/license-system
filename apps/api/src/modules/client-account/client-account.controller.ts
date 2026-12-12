import { Controller, Get, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { ClientAccount, ClientMeta, ClientRenewalInfo } from '@license-system/shared';
import type { Response } from 'express';
import type { ClientSessionContext } from '../../common/auth/client-request';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { CurrentClientSession } from '../../common/auth/current-client-session.decorator';
import { ClientAccountService } from './client-account.service';

/**
 * Dữ liệu cho màn hình phần mềm (`/api/client`, architecture 7.2; Story 3.6). `account`,
 * `renewal-info` cần phiên (`ClientSessionGuard`, khách bị buộc đổi mật khẩu nhận 403
 * `MUST_CHANGE_PASSWORD`) và chỉ trả dữ liệu của khách của phiên. `meta`, `logo` công khai (màn hình
 * đăng nhập), chỉ chịu giới hạn chung theo IP.
 */
@Controller('client')
export class ClientAccountController {
  constructor(private readonly account: ClientAccountService) {}

  /** Thông tin tài khoản (FR-69): `ClientAccount`. */
  @Get('account')
  @UseGuards(ClientSessionGuard)
  getAccount(@CurrentClientSession() session: ClientSessionContext): Promise<ClientAccount> {
    return this.account.account(session);
  }

  /** Bảng giá, ngân hàng, VietQR gói mặc định, người hỗ trợ (FR-70): `ClientRenewalInfo`. */
  @Get('renewal-info')
  @UseGuards(ClientSessionGuard)
  getRenewalInfo(
    @CurrentClientSession() session: ClientSessionContext,
  ): Promise<ClientRenewalInfo> {
    return this.account.renewalInfo(session);
  }

  /** Liên hệ hỗ trợ, tên công ty, link logo (FR-130). Công khai. */
  @Get('meta')
  getMeta(): Promise<ClientMeta> {
    return this.account.meta();
  }

  /** Ảnh logo công ty. Công khai; chưa có logo thì 404 `NOT_FOUND`. */
  @Get('logo')
  async getLogo(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const logo = await this.account.logo();
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(logo.data, { type: logo.contentType, length: logo.data.length });
  }
}
