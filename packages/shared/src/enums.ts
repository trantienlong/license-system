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
