import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import type { ClientLoginResponse } from '@license-system/shared';
import type { Request } from 'express';
import { AllowClientMustChangePassword } from '../../common/auth/allow-client-must-change-password.decorator';
import type { ClientSessionContext } from '../../common/auth/client-request';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { CurrentClientSession } from '../../common/auth/current-client-session.decorator';
import { ClientAuthService } from './client-auth.service';
import { ClientChangePasswordDto } from './dto/client-change-password.dto';
import { ClientLoginDto } from './dto/client-login.dto';

/**
 * Đăng nhập, đổi mật khẩu, đăng xuất của phần mềm (`/api/client/auth`, architecture 7.2, 7.3).
 * Login công khai (chưa có token phiên); service lấy IP từ request (khóa tạm theo `clientIp(req)`,
 * lưu địa chỉ trần). Change-password và logout (Story 3.6) cần phiên (`ClientSessionGuard`) và được
 * miễn chặn `MUST_CHANGE_PASSWORD` (`@AllowClientMustChangePassword()`); dữ liệu chỉ theo phiên của
 * request, không nhận id khách.
 */
@Controller('client/auth')
export class ClientAuthController {
  constructor(private readonly auth: ClientAuthService) {}

  /**
   * `200 { sessionToken, mustChangePassword, envelope }` · `401 INVALID_CREDENTIALS` ·
   * `429 RATE_LIMITED` · `403 LOCKED / DELETED / DEVICE_LIMIT / TRIAL_USED_ON_DEVICE` (kèm
   * `details.envelope`) · `409 SESSION_ACTIVE_ELSEWHERE`.
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() body: ClientLoginDto, @Req() req: Request): Promise<ClientLoginResponse> {
    return this.auth.login(body, req);
  }

  /**
   * `{ currentPassword?, newPassword }` → `204` · `400 VALIDATION_ERROR` (body sai, hoặc thiếu
   * `currentPassword` khi không bị buộc đổi) · `400 INVALID_CURRENT_PASSWORD` · `409 CONFLICT` · lỗi
   * phiên của guard (`401`, `400` header).
   */
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ClientSessionGuard)
  @AllowClientMustChangePassword()
  changePassword(
    @CurrentClientSession() session: ClientSessionContext,
    @Body() body: ClientChangePasswordDto,
  ): Promise<void> {
    return this.auth.changePassword(session, body);
  }

  /** `204`: phiên của request kết thúc (`LOGOUT`) · lỗi phiên của guard. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ClientSessionGuard)
  @AllowClientMustChangePassword()
  logout(@CurrentClientSession() session: ClientSessionContext): Promise<void> {
    return this.auth.logout(session);
  }
}
