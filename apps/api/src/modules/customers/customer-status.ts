import { CustomerStatus, CustomerStatusFilter } from '@license-system/shared';
import { daysLeft, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { Prisma } from '../../generated/prisma/client';

/** Các trường của `Customer` dùng để tính trạng thái. */
export interface CustomerStatusFields {
  deletedAt: Date | null;
  locked: boolean;
  /** `null` = chưa kích hoạt (chờ thanh toán). */
  expiresAt: Date | null;
  isTrial: boolean;
}

/**
 * Trạng thái hiển thị của khách (PRD FR-23, `architecture.md` 6.2). Không lưu trong DB (AGENTS.md
 * quy tắc 2). Thứ tự ưu tiên: đã xóa → bị khóa → chờ thanh toán → hết hạn (`expiresAt <= now`) →
 * sắp hết hạn (`daysLeft <= warnDays`, kể cả khách dùng thử) → dùng thử / đang hoạt động.
 * Envelope của License API không dùng hàm này để đặt `status` (mục 8.1). Lọc danh sách theo trạng
 * thái dùng điều kiện SQL tương đương, không lọc trong bộ nhớ.
 */
export function customerStatus(
  c: CustomerStatusFields,
  now: Date,
  warnDays: number,
): CustomerStatus {
  if (c.deletedAt) return CustomerStatus.DELETED;
  if (c.locked) return CustomerStatus.LOCKED;
  if (!c.expiresAt) return CustomerStatus.PENDING_PAYMENT;
  if (c.expiresAt.getTime() <= now.getTime()) return CustomerStatus.EXPIRED;
  if (daysLeft(c.expiresAt, now) <= warnDays) return CustomerStatus.EXPIRING_SOON;
  return c.isTrial ? CustomerStatus.TRIAL : CustomerStatus.ACTIVE;
}

/**
 * Điều kiện Prisma của một bộ lọc trạng thái, tương đương `customerStatus()` (architecture 6.2) để
 * lọc và đếm ở DB thay vì trong bộ nhớ. Không có điều kiện khách đã xóa: truyền kết quả làm `extra`
 * của `CustomerScopeService.customerWhere` (phạm vi đã loại khách đã xóa).
 *
 * `daysLeft(expiresAt, now) <= warnDays` ⇔ `expiresAt < warnEnd`, với `warnEnd` là 00:00 VN của
 * ngày sau ngày hôm nay + `warnDays`. `TRIAL` gồm cả khách thử sắp hết hạn (khác `customerStatus()`,
 * vốn trả `EXPIRING_SOON` cho khách đó), nên các bộ lọc không loại trừ nhau.
 */
export function customerStatusWhere(
  filter: CustomerStatusFilter,
  now: Date,
  warnDays: number,
): Prisma.CustomerWhereInput {
  const warnEnd = vnStartOfDayAfter(now, warnDays + 1);
  switch (filter) {
    case CustomerStatusFilter.LOCKED:
      return { locked: true };
    case CustomerStatusFilter.PENDING_PAYMENT:
      return { locked: false, expiresAt: null };
    case CustomerStatusFilter.EXPIRED:
      return { locked: false, expiresAt: { lte: now } };
    case CustomerStatusFilter.EXPIRING_SOON:
      return { locked: false, expiresAt: { gt: now, lt: warnEnd } };
    case CustomerStatusFilter.TRIAL:
      return { locked: false, isTrial: true, expiresAt: { gt: now } };
    case CustomerStatusFilter.ACTIVE:
      return { locked: false, isTrial: false, expiresAt: { gte: warnEnd } };
  }
}

/** Cửa sổ "vừa hết hạn" (architecture 9): hết hạn trong số ngày này trở lại, tính theo thời điểm. */
export const RECENTLY_EXPIRED_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * Khách "vừa hết hạn" (architecture 9; Story 5.1 phương án a): chưa khóa và
 * `now − 7 ngày < expiresAt ≤ now` (7 × 24 giờ tính theo thời điểm, không theo ngày VN). Khách bị
 * khóa không tính, để số "vừa hết hạn" nằm trong bộ lọc "Hết hạn" của danh sách
 * (`customerStatusWhere(EXPIRED)`). Điều kiện chung của thông báo `EXPIRED` (`NotificationsCron`) và
 * số khách vừa hết hạn của `GET /notifications/login-summary` (Story 5.3).
 *
 * Như `customerStatusWhere`, không có điều kiện khách đã xóa: truyền kết quả làm `extra` của
 * `CustomerScopeService.customerWhere` (phạm vi đã loại khách đã xóa); tác vụ hệ thống không có người
 * gọi (cron) thì tự thêm `deletedAt: null`.
 */
export function recentlyExpiredWhere(now: Date): Prisma.CustomerWhereInput {
  return {
    locked: false,
    expiresAt: { gt: new Date(now.getTime() - RECENTLY_EXPIRED_DAYS * DAY_MS), lte: now },
  };
}
