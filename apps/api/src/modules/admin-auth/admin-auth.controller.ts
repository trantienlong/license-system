import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { AdminMe, AdminTokenResponse, ForgotPasswordStatus } from '@license-system/shared';
import type { Request, Response } from 'express';
import { toAdminMe } from '../../common/auth/admin-request';
import { AllowMustChangePassword } from '../../common/auth/allow-must-change-password.decorator';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AppException } from '../../common/errors/app.exception';
import { clientIp } from '../../common/http/client-ip';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { type AdminSession, AdminAuthService } from './admin-auth.service';
import { AdminChangePasswordDto } from './dto/admin-change-password.dto';
import { AdminForgotPasswordDto } from './dto/admin-forgot-password.dto';
import { AdminLoginDto } from './dto/admin-login.dto';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { PasswordResetService } from './password-reset.service';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie';
import type { RequestMeta } from './refresh-tokens.service';

const USER_AGENT_MAX_LENGTH = 512;

function requestMeta(req: Request): RequestMeta {
  return {
    ip: clientIp(req),
    userAgent: req.get('user-agent')?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
  };
}

function tokenResponse(session: AdminSession): AdminTokenResponse {
  return { accessToken: session.accessToken, expiresIn: session.expiresIn };
}

/** Lỗi khiến refresh token trong cookie không còn dùng được (401, 403). */
function rejectsRefreshToken(err: unknown): boolean {
  if (!(err instanceof AppException)) {
    return false;
  }
  const status = err.getStatus();
  return status === HttpStatus.UNAUTHORIZED || status === HttpStatus.FORBIDDEN;
}

@Controller('admin/auth')
export class AdminAuthController {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly passwordReset: PasswordResetService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: AdminLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminTokenResponse> {
    const session = await this.auth.login(body, requestMeta(req));
    setRefreshCookie(res, session.refreshToken, this.env.REFRESH_TTL_DAYS);
    return tokenResponse(session);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminTokenResponse> {
    try {
      const session = await this.auth.refresh(readRefreshCookie(req), requestMeta(req));
      setRefreshCookie(res, session.refreshToken, this.env.REFRESH_TTL_DAYS);
      return tokenResponse(session);
    } catch (err) {
      if (rejectsRefreshToken(err)) {
        clearRefreshCookie(res);
      }
      throw err;
    }
  }

  /**
   * Công khai: 204 và xóa cookie, kể cả khi không có cookie hoặc token không hợp lệ. Bước thu hồi
   * lỗi (5xx) thì vẫn xóa cookie (`finally`).
   */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    try {
      await this.auth.logout(readRefreshCookie(req));
    } finally {
      clearRefreshCookie(res);
    }
  }

  /** Dùng được cả khi đang bị buộc đổi mật khẩu: giao diện cần `mustChangePassword` để chuyển trang. */
  @Get('me')
  @UseGuards(JwtAdminGuard, RolesGuard)
  @AllowMustChangePassword()
  me(@CurrentUser() user: AdminMe): AdminMe {
    return toAdminMe(user);
  }

  /**
   * Tự đổi mật khẩu (FR-03), dùng được khi đang bị buộc đổi (FR-11). Giữ phiên của cookie
   * `refresh_token` trong request, thu hồi refresh token của các phiên khác. Trả `AdminMe` mới.
   */
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAdminGuard, RolesGuard)
  @AllowMustChangePassword()
  changePassword(
    @CurrentUser() user: AdminMe,
    @Body() body: AdminChangePasswordDto,
    @Req() req: Request,
  ): Promise<AdminMe> {
    return this.auth.changePassword(user.id, body, readRefreshCookie(req));
  }

  /**
   * Công khai: trang đăng nhập hỏi có hiện link "Quên mật khẩu?" không. Trả đúng
   * `{ enabled }` (SMTP đã cấu hình), không có dữ liệu SMTP nào khác.
   */
  @Get('forgot-password/status')
  forgotPasswordStatus(): Promise<ForgotPasswordStatus> {
    return this.passwordReset.status();
  }

  /**
   * Công khai: gửi link đặt lại mật khẩu qua email (FR-04). Luôn 204 không body với mọi username
   * hợp lệ (có email, không email, không tồn tại, bị tắt, SMTP chưa cấu hình), không chờ SMTP.
   */
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  forgotPassword(@Body() body: AdminForgotPasswordDto): Promise<void> {
    return this.passwordReset.request(body);
  }

  /**
   * Công khai: đặt mật khẩu mới bằng token của link (dùng một lần, sống 30 phút), thu hồi mọi phiên.
   * Token không dùng được: 400 `RESET_TOKEN_INVALID`. Thành công thì xóa khóa tạm đăng nhập của
   * username từ IP của request.
   */
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetPassword(@Body() body: AdminResetPasswordDto, @Req() req: Request): Promise<void> {
    return this.passwordReset.reset(body, clientIp(req));
  }
}
