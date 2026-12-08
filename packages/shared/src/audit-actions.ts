/**
 * Tên hành động và loại đối tượng của nhật ký thao tác (FR-120, AGENTS.md quy tắc 7). Nguồn duy
 * nhất: `AuditService.log` chỉ nhận giá trị ở đây (chuỗi lạ thì typecheck lỗi), API lọc nhật ký
 * và trang Nhật ký dùng cùng danh sách và nhãn. Story sau thêm hành động mới thì thêm cả mã lẫn nhãn.
 */
export const AuditAction = {
  /** CLI `seed-admin` tạo Admin đầu tiên (Story 1.2). */
  ADMIN_SEED: 'ADMIN_SEED',
  /** CLI `reset-admin-password` đặt mật khẩu tạm cho Admin (Story 1.2). */
  ADMIN_PASSWORD_RESET: 'ADMIN_PASSWORD_RESET',
  /** Người dùng web admin tự đổi mật khẩu (Story 1.6). */
  PASSWORD_CHANGE: 'PASSWORD_CHANGE',
  /** Admin sửa một nhóm cấu hình hoặc tải logo công ty (Story 1.9). `entityId` là tên nhóm. */
  SETTINGS_UPDATE: 'SETTINGS_UPDATE',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

/** Nhãn tiếng Việt của từng hành động, hiển thị trên trang Nhật ký. */
export const AUDIT_ACTION_LABELS: Readonly<Record<AuditAction, string>> = Object.freeze({
  ADMIN_SEED: 'Tạo Admin đầu tiên',
  ADMIN_PASSWORD_RESET: 'Đặt lại mật khẩu Admin',
  PASSWORD_CHANGE: 'Tự đổi mật khẩu',
  SETTINGS_UPDATE: 'Sửa cấu hình',
});

/** Loại đối tượng của bản ghi nhật ký. Giá trị là tên model Prisma. */
export const AuditEntityType = {
  ADMIN_USER: 'AdminUser',
  SETTING: 'Setting',
} as const;
export type AuditEntityType = (typeof AuditEntityType)[keyof typeof AuditEntityType];

/** Nhãn tiếng Việt của từng loại đối tượng, hiển thị trên trang Nhật ký. */
export const AUDIT_ENTITY_TYPE_LABELS: Readonly<Record<AuditEntityType, string>> = Object.freeze({
  AdminUser: 'Tài khoản admin',
  Setting: 'Cấu hình',
});
