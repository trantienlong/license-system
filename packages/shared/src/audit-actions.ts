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
  /**
   * Người dùng web admin đặt lại mật khẩu bằng link email (Story 1.7). Chưa đăng nhập nên actor là
   * null; `before` / `after` chỉ có `mustChangePassword`.
   */
  PASSWORD_RESET: 'PASSWORD_RESET',
  /** Admin sửa một nhóm cấu hình hoặc tải logo công ty (Story 1.9). `entityId` là tên nhóm. */
  SETTINGS_UPDATE: 'SETTINGS_UPDATE',
  /** Admin tạo nhân viên (Story 1.10). Các hành động `STAFF_*` có `entityType` `AdminUser`. */
  STAFF_CREATE: 'STAFF_CREATE',
  /** Admin sửa thông tin nhân viên; `before` / `after` chỉ gồm các trường đổi. */
  STAFF_UPDATE: 'STAFF_UPDATE',
  STAFF_ACTIVATE: 'STAFF_ACTIVATE',
  STAFF_DEACTIVATE: 'STAFF_DEACTIVATE',
  /** Admin reset mật khẩu nhân viên (mật khẩu tạm không bao giờ vào nhật ký). */
  STAFF_PASSWORD_RESET: 'STAFF_PASSWORD_RESET',
  /** Admin xóa mềm nhân viên. */
  STAFF_DELETE: 'STAFF_DELETE',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

/** Nhãn tiếng Việt của từng hành động, hiển thị trên trang Nhật ký. */
export const AUDIT_ACTION_LABELS: Readonly<Record<AuditAction, string>> = Object.freeze({
  ADMIN_SEED: 'Tạo Admin đầu tiên',
  ADMIN_PASSWORD_RESET: 'Đặt lại mật khẩu Admin',
  PASSWORD_CHANGE: 'Tự đổi mật khẩu',
  PASSWORD_RESET: 'Đặt lại mật khẩu qua email',
  SETTINGS_UPDATE: 'Sửa cấu hình',
  STAFF_CREATE: 'Tạo nhân viên',
  STAFF_UPDATE: 'Sửa nhân viên',
  STAFF_ACTIVATE: 'Kích hoạt nhân viên',
  STAFF_DEACTIVATE: 'Tắt nhân viên',
  STAFF_PASSWORD_RESET: 'Reset mật khẩu nhân viên',
  STAFF_DELETE: 'Xóa nhân viên',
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
