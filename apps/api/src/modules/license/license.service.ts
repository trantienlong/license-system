import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ErrorCode, type LicenseCheckResponse } from '@license-system/shared';
import { PinoLogger } from 'nestjs-pino';
import {
  type ClientRejectionRequest,
  type ClientSessionContext,
  logClientRejection,
  sessionEndedCode,
} from '../../common/auth/client-request';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { vnDate } from '../../common/time/vnTime';
import type { SessionEndReason } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppVersionsService } from '../app-versions/app-versions.service';
import { SettingsService } from '../settings/settings.service';
import { LicenseSigner } from './license-signer';
import {
  type LicenseCustomer,
  buildLicensePayload,
  heartbeatMinutes,
  licenseUpdate,
} from './license-payload';

type TouchMode = 'check' | 'heartbeat';

interface LockedSession {
  lastHeartbeatAt: Date;
  endedAt: Date | null;
  endReason: SessionEndReason | null;
}

/**
 * `POST /api/client/license/check` và `/heartbeat` (architecture 7.4, Story 3.3). Phiên đã qua
 * `ClientSessionGuard`; mỗi request một transaction khóa dòng khách rồi dòng phiên.
 */
@Injectable()
export class LicenseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly appVersions: AppVersionsService,
    private readonly signer: LicenseSigner,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(LicenseService.name);
  }

  /** Envelope trạng thái hiện tại; đặt `lastHeartbeatAt = now` mà không cộng phút sử dụng. */
  check(
    ctx: ClientSessionContext,
    nonce: string,
    req: ClientRejectionRequest,
  ): Promise<LicenseCheckResponse> {
    return this.touch(ctx, nonce, req, 'check');
  }

  /** Như `check`, thêm cộng phút sử dụng từ lần heartbeat trước vào `UsageDaily` của ngày giờ VN. */
  heartbeat(
    ctx: ClientSessionContext,
    nonce: string,
    req: ClientRejectionRequest,
  ): Promise<LicenseCheckResponse> {
    return this.touch(ctx, nonce, req, 'heartbeat');
  }

  /**
   * Khóa `Customer` (FOR UPDATE) trước rồi `ClientSession`: cùng thứ tự với reset mật khẩu
   * (`CustomersService.lockInScope`), login và thu hồi thiết bị, nên các giao dịch nhiều dòng xếp
   * hàng ở dòng khách, không vòng chờ. Khóa phiên giữ cho heartbeat song song của một phiên chỉ cộng
   * một lần delta. `now` đọc sau khi có khóa, nên `lastHeartbeatAt` không lùi khi các request xếp
   * hàng. Phiên kết thúc giữa guard và lúc khóa thì 401 như guard.
   *
   * Cấu hình `license` và cấu hình phiên bản (khối `update`, Story 3.4) đọc song song trước
   * transaction, không giữ khóa; `ctx.appVersion` là `X-App-Version` đã qua `appVersionSchema`.
   */
  private async touch(
    ctx: ClientSessionContext,
    nonce: string,
    req: ClientRejectionRequest,
    mode: TouchMode,
  ): Promise<LicenseCheckResponse> {
    const [license, versions] = await Promise.all([
      this.settings.get('license'),
      this.appVersions.updateConfig(),
    ]);
    const { customer, now } = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<LicenseCustomer[]>`
        SELECT "id", "code", "deletedAt", "locked", "lockedReason", "expiresAt", "isTrial"
        FROM "Customer" WHERE "id" = ${ctx.customerId}::uuid FOR UPDATE`;
      const [session] = await tx.$queryRaw<LockedSession[]>`
        SELECT "lastHeartbeatAt", "endedAt", "endReason"
        FROM "ClientSession" WHERE "id" = ${ctx.sessionId}::uuid FOR UPDATE`;
      if (!locked || !session || session.endedAt !== null) {
        const error = new AppException(
          HttpStatus.UNAUTHORIZED,
          session ? sessionEndedCode(session.endReason) : ErrorCode.SESSION_REVOKED,
        );
        logClientRejection(this.logger, req, error, ctx);
        throw error;
      }

      const at = this.clock.now();
      if (mode === 'heartbeat') {
        const minutes = heartbeatMinutes(
          session.lastHeartbeatAt,
          at,
          license.heartbeatIntervalMinutes,
        );
        if (minutes > 0) {
          await tx.$executeRaw`
            INSERT INTO "UsageDaily" ("customerId", "date", "minutes")
            VALUES (${ctx.customerId}::uuid, ${vnDate(at)}::date, ${minutes}::int)
            ON CONFLICT ("customerId", "date")
            DO UPDATE SET "minutes" = "UsageDaily"."minutes" + EXCLUDED."minutes"`;
        }
      }
      await tx.clientSession.update({
        where: { id: ctx.sessionId },
        data: { lastHeartbeatAt: at, appVersion: ctx.appVersion },
        select: { id: true },
      });
      await tx.device.update({
        where: { id: ctx.deviceId },
        data: { lastSeenAt: at, appVersion: ctx.appVersion },
        select: { id: true },
      });
      await tx.customer.update({
        where: { id: ctx.customerId },
        data: { lastSeenAt: at },
        select: { id: true },
      });
      return { customer: locked, now: at };
    });

    const payload = buildLicensePayload({
      customer,
      session: ctx,
      license,
      now,
      nonce,
      update: licenseUpdate(ctx.appVersion, versions),
    });
    return { envelope: this.signer.sign(payload) };
  }
}
