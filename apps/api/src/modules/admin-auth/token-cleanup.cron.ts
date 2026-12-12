import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CRON_TX_TIMEOUT_MS, CronLockKey, tryCronLock } from '../../common/cron/cron-lock';
import { CLOCK, type Clock } from '../../common/time/clock';
import { VN_ZONE } from '../../common/time/vnTime';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';

/** Tên job trong `SchedulerRegistry` và lịch: 03:00 giờ VN hằng ngày. */
export const TOKEN_CLEANUP_CRON_JOB = 'token-cleanup';
export const TOKEN_CLEANUP_CRON = '0 3 * * *';

/** Số dòng đã xóa của một lượt dọn; null khi lượt khác đang giữ khóa. */
export type TokenCleanupResult = { refreshTokens: number; passwordResetTokens: number } | null;

/**
 * Dọn token hết hạn hằng ngày lúc 03:00 giờ VN (Story 5.1, architecture 9; deferred-work mục 3):
 * xóa `RefreshToken` và `PasswordResetToken` có `expiresAt <= now`. Token còn hạn giữ nguyên, kể cả
 * refresh token đã bị thu hồi (phát hiện dùng lại vẫn cần dòng đó; token hết hạn bị từ chối 401 dù
 * còn dòng hay không, nên xóa không đổi kết quả của refresh). Không đụng `ClientSession` ("Ghi nhớ
 * đăng nhập" của phần mềm khách). Chạy trong một transaction tương tác giữ khóa advisory của cron
 * (`CronLockKey.TOKEN_CLEANUP`); lượt khác đang chạy thì trả null, không xóa gì. Không ghi nhật ký
 * (không có người thao tác, không đổi dữ liệu nghiệp vụ); log số dòng đã xóa. `CRON_ENABLED` false
 * thì handler không làm gì.
 */
@Injectable()
export class TokenCleanupCron {
  private readonly logger = new Logger(TokenCleanupCron.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Cron(TOKEN_CLEANUP_CRON, { name: TOKEN_CLEANUP_CRON_JOB, timeZone: VN_ZONE })
  async daily(): Promise<void> {
    if (!this.env.CRON_ENABLED) {
      return;
    }
    try {
      const result = await this.run();
      if (result === null) {
        this.logger.log('Bỏ qua lượt dọn token: lượt khác đang chạy.');
      } else {
        this.logger.log(
          `Đã xóa ${result.refreshTokens} refresh token và ${result.passwordResetTokens} token đặt lại mật khẩu hết hạn.`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Lượt dọn token lỗi: ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
    }
  }

  /** Một lượt dọn. Public để e2e gọi trực tiếp (không phụ thuộc `CRON_ENABLED`). */
  async run(): Promise<TokenCleanupResult> {
    const now = this.clock.now();
    return this.prisma.$transaction(
      async (tx) => {
        if (!(await tryCronLock(tx, CronLockKey.TOKEN_CLEANUP))) {
          return null;
        }
        const refresh = await tx.refreshToken.deleteMany({ where: { expiresAt: { lte: now } } });
        const reset = await tx.passwordResetToken.deleteMany({
          where: { expiresAt: { lte: now } },
        });
        return { refreshTokens: refresh.count, passwordResetTokens: reset.count };
      },
      { timeout: CRON_TX_TIMEOUT_MS },
    );
  }
}
