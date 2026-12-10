import { DiscountRejectReason } from '@license-system/shared';

/** Các cột của `DiscountCode` mà quy tắc hiệu lực đọc. */
export interface DiscountRuleRow {
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  maxUses: number | null;
  usedCount: number;
  planIds: readonly string[];
  /** Bỏ qua khi người gọi đã lọc `deletedAt: null`. */
  deletedAt?: Date | null;
}

/**
 * Lý do mã giảm giá không dùng được cho đơn có gói `planId` (null: đơn tự nhập thời hạn) tại thời
 * điểm `now`, hoặc null khi dùng được. Hàm thuần, kiểm theo thứ tự cố định và trả lý do đầu tiên
 * đúng: `NOT_FOUND` (không có hoặc đã xóa mềm), `INACTIVE`, `NOT_STARTED` (`now < startsAt`),
 * `EXPIRED` (`now > endsAt`), `EXHAUSTED` (`maxUses` khác null và `usedCount ≥ maxUses`),
 * `PLAN_NOT_APPLICABLE` (mã có danh sách gói mà `planId` không nằm trong đó). Hai mốc thời gian tính
 * cả hai đầu. Story 2.7 dùng lại khi tạo đơn.
 */
export function discountRejection(
  row: DiscountRuleRow | null,
  planId: string | null,
  now: Date,
): DiscountRejectReason | null {
  if (row === null || (row.deletedAt !== undefined && row.deletedAt !== null)) {
    return DiscountRejectReason.NOT_FOUND;
  }
  if (!row.isActive) {
    return DiscountRejectReason.INACTIVE;
  }
  const time = now.getTime();
  if (row.startsAt !== null && time < row.startsAt.getTime()) {
    return DiscountRejectReason.NOT_STARTED;
  }
  if (row.endsAt !== null && time > row.endsAt.getTime()) {
    return DiscountRejectReason.EXPIRED;
  }
  if (row.maxUses !== null && row.usedCount >= row.maxUses) {
    return DiscountRejectReason.EXHAUSTED;
  }
  if (row.planIds.length > 0 && (planId === null || !row.planIds.includes(planId))) {
    return DiscountRejectReason.PLAN_NOT_APPLICABLE;
  }
  return null;
}
