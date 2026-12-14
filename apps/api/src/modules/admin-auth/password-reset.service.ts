import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminForgotPasswordInput,
  type AdminResetPasswordInput,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  type ForgotPasswordStatus,
  PASSWORD_RESET_TTL_MINUTES,
} from '@license-system/shared';
import { PinoLogger } from 'nestjs-pino';
import { AuditService } from '../../common/audit/audit.service';
import { AdminUserCache } from '../../common/auth/admin-user.cache';
import { hashPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { AdminRole, type Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SmtpMailService, smtpErrorReason } from '../settings/smtp-mail.service';
import { LoginAttemptsService } from './login-attempts.service';
import { RefreshTokensService, lockUserTokens } from './refresh-tokens.service';

const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60_000;

export const RESET_EMAIL_SUBJECT = 'Đặt lại mật khẩu License Admin';

/** Người nhận link đặt lại: user chưa xóa, đang hoạt động, có email. */
interface ResetRecipient {
  id: string;
  username: string;
  fullName: string;
  email: string;
}

/**
 * DB lưu sha256 (hex) của token đặt lại, không lưu token. Viết riêng, không dùng chung
 * `hashRefreshToken`: hai loại token có vòng đời khác nhau.
 */
export function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Vô hiệu mọi link đặt lại chưa dùng của user (`usedAt = now`, Story 7.2, deferred-work mục 4): gọi
 * khi mật khẩu hoặc email đổi bằng đường khác (tự đổi mật khẩu, Admin reset, đổi email, tắt, xóa
 * mềm, CLI `reset-admin-password`) và khi đặt lại bằng một link (các link khác). Gọi trong
 * transaction đang giữ `lockUserTokens(tx, adminUserId)`: `request` ghi link mới và `reset` giành
 * token sau khi lấy cùng khóa, nên link cũ (hay link tạo song song) không lọt qua giữa hai bước.
 * Trả số link bị vô hiệu.
 */
export async function invalidateResetTokensIn(
  tx: Pick<Prisma.TransactionClient, 'passwordResetToken'>,
  adminUserId: string,
  now: Date,
): Promise<number> {
  const { count } = await tx.passwordResetToken.updateMany({
    where: { adminUserId, usedAt: null },
    data: { usedAt: now },
  });
  return count;
}

/** Thân email đặt lại mật khẩu (text thuần). */
export function resetEmailText(user: Pick<ResetRecipient, 'username' | 'fullName'>, link: string) {
  return [
    `Xin chào ${user.fullName},`,
    '',
    `Có yêu cầu đặt lại mật khẩu cho tài khoản ${user.username}. Mở link dưới đây để đặt mật khẩu mới. Link hết hạn sau ${PASSWORD_RESET_TTL_MINUTES} phút và chỉ dùng được một lần.`,
    '',
    link,
    '',
    'Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên.',
  ].join('\n');
}

function invalidResetToken(): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.RESET_TOKEN_INVALID);
}

/**
 * Quên mật khẩu web admin (FR-04, Story 1.7): gửi link đặt lại qua email, đặt lại mật khẩu bằng
 * token trong link. Token 32 byte ngẫu nhiên (base64url), DB chỉ lưu sha256, sống 30 phút, dùng
 * một lần. Mọi mốc thời gian lấy từ `CLOCK`. Không bao giờ log, trả về hay ghi nhật ký token, link
 * hay mật khẩu.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: SmtpMailService,
    private readonly refreshTokens: RefreshTokensService,
    private readonly attempts: LoginAttemptsService,
    private readonly audit: AuditService,
    private readonly users: AdminUserCache,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PasswordResetService.name);
  }

  /** Cờ cho trang đăng nhập: SMTP đã cấu hình chưa. Không trả gì khác về SMTP. */
  async status(): Promise<ForgotPasswordStatus> {
    return { enabled: await this.mail.isConfigured() };
  }

  /**
   * Gửi link đặt lại nếu SMTP đã cấu hình và username thuộc một nhân viên (STAFF) chưa xóa, đang
   * hoạt động, có email. ADMIN không nhận link (FR-04: Admin quên mật khẩu dùng CLI
   * `reset-admin-password`; Story 7.2, phương án b). Các trường hợp khác không làm gì. Người gọi
   * luôn trả 204 như nhau, để không lộ tài khoản nào tồn tại hay vai trò của nó. Email gửi chạy nền
   * sau khi đã ghi token: không chờ SMTP.
   * Token ghi trong transaction khóa theo user (`lockUserTokens`), đọc lại user dưới khóa và gửi tới
   * email vừa đọc lại (Story 7.2): đổi email, tắt, xóa mềm chạy song song (cùng khóa, vô hiệu link
   * chưa dùng) hoặc commit trước, khi đó không còn link nào gửi tới email cũ; hoặc commit sau và
   * vô hiệu luôn link này.
   */
  async request({ username }: AdminForgotPasswordInput): Promise<void> {
    if (!(await this.mail.isConfigured())) {
      return;
    }
    const found = await this.prisma.adminUser.findFirst({
      where: { username, role: AdminRole.STAFF, deletedAt: null, isActive: true },
      select: { id: true, username: true, fullName: true, email: true },
    });
    if (!found?.email) {
      return;
    }

    const token = randomBytes(RESET_TOKEN_BYTES).toString('base64url');
    const now = this.clock.now();
    const recipient = await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, found.id);
      const user = await tx.adminUser.findFirst({
        where: { id: found.id, role: AdminRole.STAFF, deletedAt: null, isActive: true },
        select: { id: true, username: true, fullName: true, email: true },
      });
      if (!user?.email) {
        return null;
      }
      await tx.passwordResetToken.create({
        data: {
          adminUserId: user.id,
          tokenHash: hashResetToken(token),
          expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MS),
          createdAt: now,
        },
      });
      return { ...user, email: user.email };
    });
    if (!recipient) {
      return;
    }
    // `deliver` tự bắt lỗi và ghi log, không bao giờ reject.
    void this.deliver(recipient, `${this.env.ADMIN_ORIGIN}/reset-password?token=${token}`);
  }

  /**
   * Đặt lại mật khẩu bằng token của link. `ip` là IP client của request đặt lại.
   * 1. Tìm token theo hash (chỉ lấy `id`, `adminUserId`). Không thấy: 400 `RESET_TOKEN_INVALID`.
   * 2. Băm mật khẩu mới ngoài transaction (Argon2 chậm).
   * 3. Một transaction: khóa theo user trước tiên (`lockUserTokens`: hai link khác nhau của cùng
   *    user không khóa chéo nhau, và tắt / xóa user chạy song song đã commit trước khi đọc user);
   *    giành token (chưa dùng, còn hạn: `now < expiresAt`); user đã xóa hoặc bị tắt thì 400
   *    `RESET_TOKEN_INVALID` (rollback, token vẫn chưa dùng); ghi hash mới và tắt
   *    `mustChangePassword`, thu hồi mọi refresh token, đánh dấu đã dùng mọi token đặt lại khác của
   *    user, ghi nhật ký `PASSWORD_RESET`.
   * 4. Sau commit xóa cache của guard và xóa khóa tạm đăng nhập của cặp username + `ip`, để người
   *    vừa bị khóa vì nhập sai đăng nhập ngay được bằng mật khẩu mới từ cùng máy.
   * Không bao giờ trả 401 (web admin sẽ thử refresh) hay `ACCOUNT_DISABLED`.
   */
  async reset({ token, newPassword }: AdminResetPasswordInput, ip: string): Promise<void> {
    const found = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashResetToken(token) },
      select: { id: true, adminUserId: true },
    });
    if (!found) {
      throw invalidResetToken();
    }
    const { id, adminUserId } = found;
    const passwordHash = await hashPassword(newPassword);

    const username = await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, adminUserId);
      const now = this.clock.now();
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (count === 0) {
        throw invalidResetToken();
      }
      const user = await tx.adminUser.findUnique({
        where: { id: adminUserId },
        select: { username: true, isActive: true, deletedAt: true, mustChangePassword: true },
      });
      if (!user || !user.isActive || user.deletedAt !== null) {
        throw invalidResetToken();
      }

      await tx.adminUser.update({
        where: { id: adminUserId },
        data: { passwordHash, mustChangePassword: false },
      });
      await this.refreshTokens.revokeUserTokensIn(tx, adminUserId);
      await invalidateResetTokensIn(tx, adminUserId, now);
      await this.audit.log(
        {
          action: AuditAction.PASSWORD_RESET,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: adminUserId,
          before: { mustChangePassword: user.mustChangePassword },
          after: { mustChangePassword: false },
        },
        tx,
      );
      return user.username;
    });

    this.users.invalidate(adminUserId);
    this.attempts.clear(username, ip);
  }

  /** Gửi email chứa link. Lỗi chỉ ghi log (`adminUserId`, mã lỗi), không có token, link, mật khẩu. */
  private async deliver(user: ResetRecipient, link: string): Promise<void> {
    try {
      await this.mail.send({
        to: user.email,
        subject: RESET_EMAIL_SUBJECT,
        text: resetEmailText(user, link),
      });
    } catch (err) {
      this.logger.error(
        { adminUserId: user.id, reason: smtpErrorReason(err) },
        'Không gửi được email đặt lại mật khẩu',
      );
    }
  }
}
