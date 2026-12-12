import type { Prisma } from '../../generated/prisma/client';

/**
 * Không gian khóa advisory (khóa thứ nhất, int4) của tác vụ định kỳ, để không đụng khóa advisory
 * của tính năng khác (`PLAN_LOCK_NS`, `REFRESH_TOKEN_LOCK_NS`, `TRANSFER_CODE_LOCK_NS`). Khóa thứ
 * hai là `CronLockKey`.
 */
export const CRON_LOCK_NS = 0x43_52_4f_4e; // "CRON"

/** Khóa thứ hai của từng tác vụ định kỳ: mỗi tác vụ một khóa, hai tác vụ khác nhau chạy song song được. */
export const CronLockKey = {
  /** `NotificationsCron` (Story 5.1). */
  NOTIFICATIONS: 1,
  /** `TokenCleanupCron` (Story 5.1). */
  TOKEN_CLEANUP: 2,
} as const;
export type CronLockKey = (typeof CronLockKey)[keyof typeof CronLockKey];

/**
 * Thời gian tối đa của transaction một lượt cron (mặc định của Prisma là 5 giây, không đủ khi có
 * nhiều khách).
 */
export const CRON_TX_TIMEOUT_MS = 120_000;

/**
 * Chống chạy chồng (architecture 9): gọi đầu tiên trong transaction tương tác
 * (`prisma.$transaction(async (tx) => …, { timeout: CRON_TX_TIMEOUT_MS })`). Trả true khi lấy được
 * khóa; false khi lượt khác (tiến trình này hoặc instance khác) đang giữ: người gọi trả về ngay,
 * không ghi gì.
 *
 * Dùng `pg_try_advisory_xact_lock` thay cho `pg_try_advisory_lock` theo phiên: với pool của Prisma,
 * lệnh khóa và lệnh nhả gọi rời có thể chạy trên hai kết nối khác nhau và khóa bị kẹt. Khóa giao
 * dịch giữ trên kết nối của transaction (mọi lệnh của lượt chạy cùng một kết nối) và tự nhả khi
 * commit hoặc rollback.
 */
export async function tryCronLock(
  tx: Prisma.TransactionClient,
  key: CronLockKey,
): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(${CRON_LOCK_NS}::int4, ${key}::int4) AS "locked"`;
  return row?.locked === true;
}
