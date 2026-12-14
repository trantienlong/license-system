import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import { PinoLogger } from 'nestjs-pino';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import type { Prisma, RefreshToken } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Token vừa bị xoay trong khoảng này vẫn được dùng lại (nhiều tab, tải lại trang; ADR-6). */
export const REFRESH_REUSE_GRACE_MS = 10_000;
/**
 * Không gian khóa advisory (khóa thứ nhất, int4) riêng cho refresh token của web admin, để không
 * đụng khóa advisory của tính năng khác. Khóa thứ hai là `hashtext(adminUserId)`.
 */
export const REFRESH_TOKEN_LOCK_NS = 0x52_46_54_4b; // "RFTK"
const REFRESH_TOKEN_BYTES = 32;
const DAY_MS = 86_400_000;

/** Thông tin request lưu kèm refresh token. */
export interface RequestMeta {
  ip: string;
  userAgent: string | null;
}

export interface RotatedRefreshToken {
  adminUserId: string;
  /** Refresh token mới, chỉ đặt vào cookie. */
  token: string;
}

/** Kết quả của transaction xoay token. Lỗi chỉ được ném sau khi transaction đã commit. */
type RotateOutcome = { kind: 'issued'; token: string } | { kind: 'reused' } | { kind: 'disabled' };

/** DB lưu sha256 (hex) của token, không lưu token. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Xếp hàng mọi thao tác ghi lên refresh token của một user: gọi đầu tiên trong transaction tương
 * tác (`prisma.$transaction(async (tx) => …)`). Khóa advisory tự nhả khi transaction kết thúc.
 * Dùng cho xoay token, logout, thu hồi khi phát hiện dùng lại hoặc khi user bị tắt; Story 1.6 và
 * 1.10 dùng lại khi thu hồi token của user. Login cũng khóa (Story 7.2) để đọc lại hash và trạng
 * thái user trước khi cấp họ mới.
 */
export async function lockUserTokens(
  tx: Prisma.TransactionClient,
  adminUserId: string,
): Promise<void> {
  // pg_advisory_xact_lock trả void: dùng $executeRaw, không dùng $queryRaw.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${REFRESH_TOKEN_LOCK_NS}::int4, hashtext(${adminUserId}))`;
}

function invalidRefreshToken(): AppException {
  return new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
}

/**
 * Refresh token web admin: 32 byte ngẫu nhiên (base64url) trong cookie, xoay vòng theo họ
 * (`familyId`). Mọi mốc thời gian lấy từ `CLOCK`. Không bao giờ ghi token hay hash ra log.
 */
@Injectable()
export class RefreshTokensService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RefreshTokensService.name);
  }

  /** Tạo token mới trong họ `familyId`, sống `REFRESH_TTL_DAYS` ngày. Trả token thô. */
  async issue(
    adminUserId: string,
    familyId: string,
    meta: RequestMeta,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<string> {
    const token = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const now = this.clock.now();
    await db.refreshToken.create({
      data: {
        adminUserId,
        familyId,
        tokenHash: hashRefreshToken(token),
        expiresAt: new Date(now.getTime() + this.env.REFRESH_TTL_DAYS * DAY_MS),
        createdAt: now,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    return token;
  }

  /**
   * Đổi token trong cookie lấy token mới cùng họ.
   * 1. Thiếu, không tìm thấy hoặc hết hạn: 401, không thu hồi họ.
   * 2. Trong transaction đã khóa theo user (`lockUserTokens`), đọc lại token rồi quyết định:
   *    - chưa thu hồi: kiểm tra user, thu hồi nó, tạo token mới cùng họ;
   *    - vừa thu hồi (≤ 10 giây) và họ còn token sống: ân hạn, kiểm tra user rồi cấp token mới cùng
   *      họ, không thu hồi gì;
   *    - còn lại (dùng lại, logout, CLI đặt lại mật khẩu): thu hồi cả họ, log warn, 401.
   *    User tắt hoặc đã xóa: thu hồi cả họ, 403 `ACCOUNT_DISABLED`.
   * 3. Transaction trả kết quả; lỗi chỉ ném sau khi commit, để bước thu hồi không bị rollback.
   */
  async rotate(rawToken: string | undefined, meta: RequestMeta): Promise<RotatedRefreshToken> {
    if (!rawToken) {
      throw invalidRefreshToken();
    }
    const now = this.clock.now();
    const found = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      select: { id: true, adminUserId: true, familyId: true, expiresAt: true },
    });
    if (!found || found.expiresAt.getTime() <= now.getTime()) {
      throw invalidRefreshToken();
    }
    const { id, adminUserId, familyId } = found;

    const outcome = await this.prisma.$transaction(async (tx): Promise<RotateOutcome> => {
      await lockUserTokens(tx, adminUserId);
      const { revokedAt } = await tx.refreshToken.findUniqueOrThrow({
        where: { id },
        select: { revokedAt: true },
      });

      if (revokedAt === null) {
        if (!(await this.userIsActive(tx, adminUserId))) {
          await this.revokeFamilyIn(tx, familyId);
          return { kind: 'disabled' };
        }
        const { count } = await tx.refreshToken.updateMany({
          where: { id, revokedAt: null },
          data: { revokedAt: now },
        });
        if (count === 1) {
          return { kind: 'issued', token: await this.issue(adminUserId, familyId, meta, tx) };
        }
        // count = 0: một thao tác không lấy khóa (CLI reset-admin-password) vừa thu hồi token;
        // CLI thu hồi mọi token của user nên xử lý như dùng lại (bên dưới).
      } else if (
        now.getTime() - revokedAt.getTime() <= REFRESH_REUSE_GRACE_MS &&
        (await this.familyHasLiveToken(tx, familyId, now))
      ) {
        if (!(await this.userIsActive(tx, adminUserId))) {
          await this.revokeFamilyIn(tx, familyId);
          return { kind: 'disabled' };
        }
        return { kind: 'issued', token: await this.issue(adminUserId, familyId, meta, tx) };
      }

      await this.revokeFamilyIn(tx, familyId);
      return { kind: 'reused' };
    });

    switch (outcome.kind) {
      case 'issued':
        return { adminUserId, token: outcome.token };
      case 'disabled':
        throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_DISABLED);
      case 'reused':
        this.logger.warn(
          { adminUserId, familyId },
          'Refresh token đã thu hồi bị dùng lại: thu hồi cả họ',
        );
        throw invalidRefreshToken();
    }
  }

  /** Bản ghi của token thô, hoặc null. */
  findByToken(rawToken: string): Promise<RefreshToken | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
    });
  }

  /** Thu hồi mọi token chưa thu hồi của họ, trong transaction đã khóa theo user (logout). */
  async revokeFamily(adminUserId: string, familyId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, adminUserId);
      await this.revokeFamilyIn(tx, familyId);
    });
  }

  /**
   * Thu hồi mọi token chưa thu hồi của user, trừ họ `keepFamilyId` (null: thu hồi hết). Gọi trong
   * transaction đang giữ `lockUserTokens(tx, adminUserId)`. Dùng khi đổi mật khẩu (giữ phiên hiện
   * tại); Story 1.7 và 1.10 dùng lại để thu hồi mọi phiên. Trả số token bị thu hồi.
   */
  async revokeUserTokensIn(
    tx: Prisma.TransactionClient,
    adminUserId: string,
    keepFamilyId: string | null = null,
  ): Promise<number> {
    const { count } = await tx.refreshToken.updateMany({
      where: {
        adminUserId,
        revokedAt: null,
        ...(keepFamilyId !== null && { familyId: { not: keepFamilyId } }),
      },
      data: { revokedAt: this.clock.now() },
    });
    return count;
  }

  /** Thu hồi họ trong transaction đang giữ `lockUserTokens` của user sở hữu họ. */
  private async revokeFamilyIn(tx: Prisma.TransactionClient, familyId: string): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }

  private async familyHasLiveToken(
    tx: Prisma.TransactionClient,
    familyId: string,
    now: Date,
  ): Promise<boolean> {
    const live = await tx.refreshToken.findFirst({
      where: { familyId, revokedAt: null, expiresAt: { gt: now } },
      select: { id: true },
    });
    return live !== null;
  }

  /** Đọc thẳng DB (không qua cache 30 giây của guard): refresh đã phải đọc DB. */
  private async userIsActive(tx: Prisma.TransactionClient, adminUserId: string): Promise<boolean> {
    const user = await tx.adminUser.findUnique({
      where: { id: adminUserId },
      select: { isActive: true, deletedAt: true },
    });
    return user !== null && user.isActive && user.deletedAt === null;
  }
}
