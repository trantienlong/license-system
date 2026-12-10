import { CustomerStatus } from '@license-system/shared';
import { daysLeft } from '../../common/time/vnTime';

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
