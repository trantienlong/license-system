/** Vai trò người dùng web admin. Cùng dạng enum Prisma sinh ra nên gán qua lại được. */
export const AdminRole = { ADMIN: 'ADMIN', STAFF: 'STAFF' } as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

/**
 * Trạng thái hiển thị của khách. Không lưu trong DB (AGENTS.md quy tắc 2): server tính bằng
 * `customerStatus()` (Story 2.1) rồi trả về cho web admin. Web admin dùng cho `StatusTag`.
 */
export const CustomerStatus = {
  ACTIVE: 'ACTIVE',
  TRIAL: 'TRIAL',
  EXPIRING_SOON: 'EXPIRING_SOON',
  EXPIRED: 'EXPIRED',
  LOCKED: 'LOCKED',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  DELETED: 'DELETED',
} as const;
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus];

/**
 * Đơn vị thời hạn của gói và đơn (FR-46): cộng N ngày, N tháng theo lịch, hoặc N năm.
 * Cùng dạng enum Prisma `DurationUnit` nên gán qua lại được. Backend dùng cho `computeNewExpiry`.
 */
export const DurationUnit = { DAY: 'DAY', MONTH: 'MONTH', YEAR: 'YEAR' } as const;
export type DurationUnit = (typeof DurationUnit)[keyof typeof DurationUnit];

/**
 * Chính sách một phiên cùng lúc của khách (FR-64, tham số `sessionPolicy` của FR-132).
 * `KICK_OLD`: đăng nhập mới đá phiên cũ (mặc định). `REJECT_NEW`: từ chối đăng nhập mới.
 */
export const SessionPolicy = { KICK_OLD: 'KICK_OLD', REJECT_NEW: 'REJECT_NEW' } as const;
export type SessionPolicy = (typeof SessionPolicy)[keyof typeof SessionPolicy];

/**
 * Loại mã giảm giá (FR-50): giảm theo phần trăm giá niêm yết (`value` 1–100) hoặc một số tiền VND cố
 * định. Cùng dạng enum Prisma `DiscountType` nên gán qua lại được. Tiền giảm tính bằng
 * `calcDiscount()` (`discount.ts`).
 */
export const DiscountType = { PERCENT: 'PERCENT', FIXED: 'FIXED' } as const;
export type DiscountType = (typeof DiscountType)[keyof typeof DiscountType];

/**
 * Loại đơn (FR-40): `NEW` khi khách chưa từng kích hoạt (`firstActivatedAt` null) lúc tạo đơn,
 * `RENEWAL` khi đã từng. Cùng dạng enum Prisma `OrderType` nên gán qua lại được.
 */
export const OrderType = { NEW: 'NEW', RENEWAL: 'RENEWAL' } as const;
export type OrderType = (typeof OrderType)[keyof typeof OrderType];

/**
 * Trạng thái đơn (FR-40 đến FR-44): `PENDING` chờ thanh toán, `COMPLETED` đã xác nhận đã thu,
 * `CANCELLED` đã hủy khi còn chờ, `VOIDED` đã hủy sau khi hoàn tất. Cùng dạng enum Prisma
 * `OrderStatus` nên gán qua lại được.
 */
export const OrderStatus = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  VOIDED: 'VOIDED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/**
 * Phương thức nhận tiền khi xác nhận đã thu (FR-44, Story 2.9): chuyển khoản hoặc tiền mặt. Cùng
 * dạng enum Prisma `PaymentMethod` nên gán qua lại được. Nhãn tiếng Việt ở `PAYMENT_METHOD_LABELS`.
 */
export const PaymentMethod = { BANK_TRANSFER: 'BANK_TRANSFER', CASH: 'CASH' } as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/**
 * Mức độ của thông báo app (FR-110, Story 3.5): phần mềm tô xanh cho Thông tin, cam cho Cảnh báo
 * (UX 4.7). Cùng dạng enum Prisma `AnnouncementLevel` nên gán qua lại được. Nhãn tiếng Việt ở
 * `ANNOUNCEMENT_LEVEL_LABELS`.
 */
export const AnnouncementLevel = { INFO: 'INFO', WARNING: 'WARNING' } as const;
export type AnnouncementLevel = (typeof AnnouncementLevel)[keyof typeof AnnouncementLevel];

/**
 * Đối tượng của thông báo app (FR-110, Story 3.5): mọi khách, khách đang dùng một gói
 * (`currentPlanId = planId`), hoặc khách do người tạo thông báo phụ trách (`ownerId = createdById`).
 * Cùng dạng enum Prisma `AnnouncementTarget` nên gán qua lại được. Nhãn ở
 * `ANNOUNCEMENT_TARGET_LABELS`.
 */
export const AnnouncementTarget = { ALL: 'ALL', PLAN: 'PLAN', OWNER: 'OWNER' } as const;
export type AnnouncementTarget = (typeof AnnouncementTarget)[keyof typeof AnnouncementTarget];
/**
 * Loại thông báo web admin (FR-90, FR-94; architecture mục 5, 9). Cùng dạng enum Prisma
 * `NotificationType` nên gán qua lại được. Nhãn tiếng Việt ở `NOTIFICATION_TYPE_LABELS` (bộ lọc Loại
 * của trang Tất cả thông báo, Story 5.3).
 */
export const NotificationType = {
  EXPIRING_SOON: 'EXPIRING_SOON',
  EXPIRED: 'EXPIRED',
  ORDER_COMPLETED_BY_STAFF: 'ORDER_COMPLETED_BY_STAFF',
  ORDER_PENDING_LONG: 'ORDER_PENDING_LONG',
  SYSTEM: 'SYSTEM',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

/** Nhãn tiếng Việt của loại thông báo. */
export const NOTIFICATION_TYPE_LABELS: Readonly<Record<NotificationType, string>> = Object.freeze({
  EXPIRING_SOON: 'Sắp hết hạn',
  EXPIRED: 'Hết hạn',
  ORDER_COMPLETED_BY_STAFF: 'Nhân viên xác nhận đã thu',
  ORDER_PENDING_LONG: 'Đơn chờ thanh toán lâu',
  SYSTEM: 'Hệ thống',
});
