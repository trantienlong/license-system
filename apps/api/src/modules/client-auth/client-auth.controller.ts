import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { ClientLoginResponse } from '@license-system/shared';
import type { Request } from 'express';
import { ClientAuthService } from './client-auth.service';
import { ClientLoginDto } from './dto/client-login.dto';

/**
 * Đăng nhập của phần mềm (`/api/client/auth`, architecture 7.2, 7.3). Công khai (chưa có token
 * phiên); service lấy IP từ request (khóa tạm theo `clientIp(req)`, lưu địa chỉ trần). Logout,
 * change-password: Story 3.6.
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
}
