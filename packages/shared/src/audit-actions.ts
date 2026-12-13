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
  /**
   * Admin tạo gói (Story 2.3). Các hành động `PLAN_*` có `entityType` `Plan`. Thao tác đặt cờ mặc
   * định khi gia hạn cho gói P có thêm `before.defaultRenewalPlanId` (gói mặc định cũ hoặc null) và
   * `after.defaultRenewalPlanId` (P).
   */
  PLAN_CREATE: 'PLAN_CREATE',
  /** Admin sửa gói; `before` / `after` chỉ gồm các trường đổi. */
  PLAN_UPDATE: 'PLAN_UPDATE',
  PLAN_ACTIVATE: 'PLAN_ACTIVATE',
  PLAN_DEACTIVATE: 'PLAN_DEACTIVATE',
  /** Admin đặt gói mặc định khi gia hạn (gói cũ tự bỏ cờ). */
  PLAN_SET_DEFAULT_RENEWAL: 'PLAN_SET_DEFAULT_RENEWAL',
  /** Admin sắp xếp lại gói. `entityId` là `*`; `before` / `after` là `{ planIds }`. */
  PLAN_REORDER: 'PLAN_REORDER',
  /** Admin xóa mềm gói. */
  PLAN_DELETE: 'PLAN_DELETE',
  /**
   * Admin hoặc nhân viên tạo khách (Story 2.4). Các hành động `CUSTOMER_*` có `entityType`
   * `Customer` và `customerId` là id khách. Không bao giờ ghi mật khẩu hay hash.
   */
  CUSTOMER_CREATE: 'CUSTOMER_CREATE',
  /** Sửa thông tin khách (Story 2.5); `before` / `after` chỉ gồm các trường đổi. */
  CUSTOMER_UPDATE: 'CUSTOMER_UPDATE',
  /** Khóa khách (cả khóa lại để đổi lý do); `before` / `after` là `locked`, `lockedReason`, `lockedAt`. */
  CUSTOMER_LOCK: 'CUSTOMER_LOCK',
  CUSTOMER_UNLOCK: 'CUSTOMER_UNLOCK',
  /**
   * Reset mật khẩu khách: `after` có `mustChangePassword` và `endedSessions` (số phiên phần mềm bị
   * kết thúc). Mật khẩu tạm không bao giờ vào nhật ký.
   */
  CUSTOMER_PASSWORD_RESET: 'CUSTOMER_PASSWORD_RESET',
  /** Xóa mềm khách. */
  CUSTOMER_DELETE: 'CUSTOMER_DELETE',
  /**
   * Khách tự đổi mật khẩu trong phần mềm (Story 3.6, `POST /api/client/auth/change-password`), kể
   * cả khi bị buộc đổi. Khách không phải `AdminUser` nên actor là null; `before` / `after` chỉ có
   * `mustChangePassword`. Mật khẩu và hash không bao giờ vào nhật ký.
   */
  CUSTOMER_PASSWORD_CHANGE: 'CUSTOMER_PASSWORD_CHANGE',
  /**
   * Admin tạo mã giảm giá (Story 2.6). Các hành động `DISCOUNT_CODE_*` có `entityType`
   * `DiscountCode`; `before` / `after` dùng tên cột (`startsAt`, `endsAt` dạng ISO).
   */
  DISCOUNT_CODE_CREATE: 'DISCOUNT_CODE_CREATE',
  /** Admin sửa mã giảm giá; `before` / `after` chỉ gồm các trường đổi. */
  DISCOUNT_CODE_UPDATE: 'DISCOUNT_CODE_UPDATE',
  DISCOUNT_CODE_ACTIVATE: 'DISCOUNT_CODE_ACTIVATE',
  DISCOUNT_CODE_DEACTIVATE: 'DISCOUNT_CODE_DEACTIVATE',
  /** Admin xóa mềm mã giảm giá. */
  DISCOUNT_CODE_DELETE: 'DISCOUNT_CODE_DELETE',
  /**
   * Tạo đơn chờ thanh toán (Story 2.7), kể cả đơn tạo cùng khách ở chế độ "Chờ thanh toán". Các
   * hành động `ORDER_*` có `entityType` `Order` và `customerId` là khách của đơn; `after` là đơn
   * như API trả về.
   */
  ORDER_CREATE: 'ORDER_CREATE',
  /** Hủy đơn chờ; `before` / `after` là `status` (và người hủy, thời điểm hủy). */
  ORDER_CANCEL: 'ORDER_CANCEL',
  /**
   * Xác nhận đã thu (Story 2.9): đơn chờ thành hoàn tất và khách được kích hoạt / gia hạn.
   * `before` là `{ status: PENDING, customer }` (khách trước khi đổi, như `prevState`), `after` là
   * đơn như API trả về kèm `customer` (hạn, `isTrial`, gói hiện tại, số máy, ngày kích hoạt mới).
   */
  ORDER_CONFIRM: 'ORDER_CONFIRM',
  /**
   * Admin đặt hạn tùy chỉnh (Story 2.11, FR-47): `before` là `{ expiresAt }` cũ, `after` là
   * `{ expiresAt, reason }` (23:59:59 giờ VN của ngày đã chọn).
   */
  CUSTOMER_SET_EXPIRY: 'CUSTOMER_SET_EXPIRY',
  /**
   * Admin chuyển người phụ trách (Story 2.11, FR-13): mỗi khách đổi người phụ trách một dòng,
   * `before` / `after` là `{ ownerId }`. Khách đã thuộc nhân viên nhận thì không có dòng nào.
   */
  CUSTOMER_TRANSFER_OWNER: 'CUSTOMER_TRANSFER_OWNER',
  /**
   * Admin hủy giao dịch (void) đơn hoàn tất mới nhất của khách (Story 2.11, FR-48). `before` là
   * `{ status: COMPLETED, customer }` (khách trước khi void), `after` là `{ status: VOIDED,
   * voidedById, voidedAt, voidReason, customer }` (khách khôi phục từ `prevState`). Không có người
   * được tính doanh số, tỉ lệ hoa hồng (FR-106).
   */
  ORDER_VOID: 'ORDER_VOID',
  /**
   * Admin thêm phiên bản app (Story 3.4). Các hành động `APP_VERSION_*` có `entityType`
   * `AppVersion`; `after` của tạo và `before` của xóa là phiên bản như API trả về (`releasedAt` ISO).
   * Chọn bản mới nhất / tối thiểu ghi `SETTINGS_UPDATE` với `entityId` `app`.
   */
  APP_VERSION_CREATE: 'APP_VERSION_CREATE',
  /** Admin sửa phiên bản app; `before` / `after` chỉ gồm các trường đổi. */
  APP_VERSION_UPDATE: 'APP_VERSION_UPDATE',
  /** Admin xóa hẳn phiên bản app (không có thùng rác). */
  APP_VERSION_DELETE: 'APP_VERSION_DELETE',
  /**
   * Admin hoặc nhân viên tạo thông báo app (Story 3.5). Các hành động `ANNOUNCEMENT_*` có
   * `entityType` `Announcement`; `after` của tạo là thông báo như API trả về, `before` / `after` của
   * sửa dùng tên cột (`startsAt`, `endsAt` dạng ISO).
   */
  ANNOUNCEMENT_CREATE: 'ANNOUNCEMENT_CREATE',
  /** Sửa thông báo app; `before` / `after` chỉ gồm các trường đổi. */
  ANNOUNCEMENT_UPDATE: 'ANNOUNCEMENT_UPDATE',
  /** Bật / tắt thông báo app (chỉ `isActive` đổi). */
  ANNOUNCEMENT_ACTIVATE: 'ANNOUNCEMENT_ACTIVATE',
  ANNOUNCEMENT_DEACTIVATE: 'ANNOUNCEMENT_DEACTIVATE',
  /** Xóa mềm thông báo app (`deletedAt`). */
  ANNOUNCEMENT_DELETE: 'ANNOUNCEMENT_DELETE',
  /**
   * Gỡ máy của khách trên web admin (Story 3.7, FR-65): `entityType` `Device`, `customerId` là
   * khách. `before` là `{ name, revokedAt: null, revokedById: null }`, `after` là `{ name,
   * revokedAt, revokedById, endedSessions }` (số phiên đang mở trên máy bị kết thúc với
   * `DEVICE_REVOKED`). Máy đã gỡ thì không có dòng nào.
   */
  DEVICE_REVOKE: 'DEVICE_REVOKE',
  /**
   * Đá một phiên phần mềm đang mở (Story 3.7, FR-65): `entityType` `ClientSession`, `customerId`
   * là khách. `before` là `{ deviceId, endedAt: null, endReason: null }`, `after` là `{ deviceId,
   * endedAt, endReason: REVOKED_BY_ADMIN }`. Không bao giờ ghi token hay `tokenHash`. Phiên đã kết
   * thúc thì không có dòng nào.
   */
  SESSION_REVOKE: 'SESSION_REVOKE',
  /**
   * Thùng rác (Story 7.1, FR-125, FR-126): khôi phục bản ghi đã xóa mềm (`*_RESTORE`, `before` là
   * `{ deletedAt }` lúc xóa, `after` là `{ deletedAt: null }`) và xóa vĩnh viễn (`*_PURGE`, `before`
   * là ảnh chụp ngắn của bản ghi: mã, tên, username và số dòng đã xóa từng bảng; `after` null). Không
   * bao giờ ghi hash, token hay mật khẩu. `entityType` theo loại; dòng của khách có `customerId`.
   * Khôi phục khách: `after.endedSessions` là số phiên đang mở bị kết thúc với `ACCOUNT_DELETED`.
   * Khôi phục gói: `after` có `sortOrder` mới và `isDefaultRenewal`.
   */
  CUSTOMER_RESTORE: 'CUSTOMER_RESTORE',
  CUSTOMER_PURGE: 'CUSTOMER_PURGE',
  STAFF_RESTORE: 'STAFF_RESTORE',
  STAFF_PURGE: 'STAFF_PURGE',
  PLAN_RESTORE: 'PLAN_RESTORE',
  PLAN_PURGE: 'PLAN_PURGE',
  DISCOUNT_CODE_RESTORE: 'DISCOUNT_CODE_RESTORE',
  DISCOUNT_CODE_PURGE: 'DISCOUNT_CODE_PURGE',
  ANNOUNCEMENT_RESTORE: 'ANNOUNCEMENT_RESTORE',
  ANNOUNCEMENT_PURGE: 'ANNOUNCEMENT_PURGE',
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
  PLAN_CREATE: 'Tạo gói',
  PLAN_UPDATE: 'Sửa gói',
  PLAN_ACTIVATE: 'Mở bán gói',
  PLAN_DEACTIVATE: 'Ngừng bán gói',
  PLAN_SET_DEFAULT_RENEWAL: 'Đặt gói mặc định khi gia hạn',
  PLAN_REORDER: 'Sắp xếp gói',
  PLAN_DELETE: 'Xóa gói',
  CUSTOMER_CREATE: 'Tạo khách',
  CUSTOMER_UPDATE: 'Sửa khách',
  CUSTOMER_LOCK: 'Khóa khách',
  CUSTOMER_UNLOCK: 'Mở khóa khách',
  CUSTOMER_PASSWORD_RESET: 'Reset mật khẩu khách',
  CUSTOMER_DELETE: 'Xóa khách',
  CUSTOMER_PASSWORD_CHANGE: 'Khách tự đổi mật khẩu',
  DISCOUNT_CODE_CREATE: 'Tạo mã giảm giá',
  DISCOUNT_CODE_UPDATE: 'Sửa mã giảm giá',
  DISCOUNT_CODE_ACTIVATE: 'Bật mã giảm giá',
  DISCOUNT_CODE_DEACTIVATE: 'Tắt mã giảm giá',
  DISCOUNT_CODE_DELETE: 'Xóa mã giảm giá',
  ORDER_CREATE: 'Tạo đơn',
  ORDER_CANCEL: 'Hủy đơn',
  ORDER_CONFIRM: 'Xác nhận đã thu',
  CUSTOMER_SET_EXPIRY: 'Đặt hạn tùy chỉnh',
  CUSTOMER_TRANSFER_OWNER: 'Chuyển người phụ trách',
  ORDER_VOID: 'Hủy giao dịch',
  APP_VERSION_CREATE: 'Thêm phiên bản app',
  APP_VERSION_UPDATE: 'Sửa phiên bản app',
  APP_VERSION_DELETE: 'Xóa phiên bản app',
  ANNOUNCEMENT_CREATE: 'Tạo thông báo app',
  ANNOUNCEMENT_UPDATE: 'Sửa thông báo app',
  ANNOUNCEMENT_ACTIVATE: 'Bật thông báo app',
  ANNOUNCEMENT_DEACTIVATE: 'Tắt thông báo app',
  ANNOUNCEMENT_DELETE: 'Xóa thông báo app',
  DEVICE_REVOKE: 'Gỡ máy',
  SESSION_REVOKE: 'Đá phiên',
  CUSTOMER_RESTORE: 'Khôi phục khách',
  CUSTOMER_PURGE: 'Xóa vĩnh viễn khách',
  STAFF_RESTORE: 'Khôi phục nhân viên',
  STAFF_PURGE: 'Xóa vĩnh viễn nhân viên',
  PLAN_RESTORE: 'Khôi phục gói',
  PLAN_PURGE: 'Xóa vĩnh viễn gói',
  DISCOUNT_CODE_RESTORE: 'Khôi phục mã giảm giá',
  DISCOUNT_CODE_PURGE: 'Xóa vĩnh viễn mã giảm giá',
  ANNOUNCEMENT_RESTORE: 'Khôi phục thông báo app',
  ANNOUNCEMENT_PURGE: 'Xóa vĩnh viễn thông báo app',
});

/** Loại đối tượng của bản ghi nhật ký. Giá trị là tên model Prisma. */
export const AuditEntityType = {
  ADMIN_USER: 'AdminUser',
  SETTING: 'Setting',
  PLAN: 'Plan',
  CUSTOMER: 'Customer',
  DISCOUNT_CODE: 'DiscountCode',
  ORDER: 'Order',
  APP_VERSION: 'AppVersion',
  ANNOUNCEMENT: 'Announcement',
  DEVICE: 'Device',
  CLIENT_SESSION: 'ClientSession',
} as const;
export type AuditEntityType = (typeof AuditEntityType)[keyof typeof AuditEntityType];

/** Nhãn tiếng Việt của từng loại đối tượng, hiển thị trên trang Nhật ký. */
export const AUDIT_ENTITY_TYPE_LABELS: Readonly<Record<AuditEntityType, string>> = Object.freeze({
  AdminUser: 'Tài khoản admin',
  Setting: 'Cấu hình',
  Plan: 'Gói',
  Customer: 'Khách hàng',
  DiscountCode: 'Mã giảm giá',
  Order: 'Đơn hàng',
  AppVersion: 'Phiên bản app',
  Announcement: 'Thông báo app',
  Device: 'Thiết bị',
  ClientSession: 'Phiên phần mềm',
});
