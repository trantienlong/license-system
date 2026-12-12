import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import type { LicenseCheckResponse } from '@license-system/shared';
import type { ClientRequest, ClientSessionContext } from '../../common/auth/client-request';
import { ClientSessionGuard } from '../../common/auth/client-session.guard';
import { CurrentClientSession } from '../../common/auth/current-client-session.decorator';
import { ClientRateLimitGuard } from './client-rate-limit.guard';
import { LicenseCheckDto } from './dto/license-check.dto';
import { LicenseService } from './license.service';

/**
 * Kiểm tra license của phần mềm (`/api/client/license`, architecture 7.2, 7.4). Cần token phiên
 * (`ClientSessionGuard`), 30 request / phút / phiên (`ClientRateLimitGuard`). Trả `200 { envelope }`
 * với mọi trạng thái, kể cả `EXPIRED`, `LOCKED`, `DELETED`.
 */
@Controller('client/license')
@UseGuards(ClientSessionGuard, ClientRateLimitGuard)
export class LicenseController {
  constructor(private readonly license: LicenseService) {}

  @Post('check')
  @HttpCode(HttpStatus.OK)
  check(
    @CurrentClientSession() session: ClientSessionContext,
    @Body() body: LicenseCheckDto,
    @Req() req: ClientRequest,
  ): Promise<LicenseCheckResponse> {
    return this.license.check(session, body.nonce, req);
  }

  /** Như check, thêm cộng phút sử dụng. */
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  heartbeat(
    @CurrentClientSession() session: ClientSessionContext,
    @Body() body: LicenseCheckDto,
    @Req() req: ClientRequest,
  ): Promise<LicenseCheckResponse> {
    return this.license.heartbeat(session, body.nonce, req);
  }
}
