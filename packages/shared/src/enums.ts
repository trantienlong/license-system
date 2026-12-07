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
