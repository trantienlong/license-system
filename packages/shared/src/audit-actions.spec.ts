import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_TYPE_LABELS,
  AuditAction,
  AuditEntityType,
} from './index';

describe('AuditAction', () => {
  it('has UPPER_SNAKE values equal to keys', () => {
    for (const [key, value] of Object.entries(AuditAction)) {
      expect(value).toBe(key);
      expect(value).toMatch(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/);
    }
  });

  it('has the CLI actions of Story 1.2', () => {
    expect(AuditAction).toMatchObject({
      ADMIN_SEED: 'ADMIN_SEED',
      ADMIN_PASSWORD_RESET: 'ADMIN_PASSWORD_RESET',
    });
  });

  it('has the self-service password change of Story 1.6', () => {
    expect(AuditAction.PASSWORD_CHANGE).toBe('PASSWORD_CHANGE');
    expect(AUDIT_ACTION_LABELS.PASSWORD_CHANGE).toBe('Tự đổi mật khẩu');
  });

  it('has the email password reset of Story 1.7', () => {
    expect(AuditAction.PASSWORD_RESET).toBe('PASSWORD_RESET');
    expect(AUDIT_ACTION_LABELS.PASSWORD_RESET).toBe('Đặt lại mật khẩu qua email');
  });

  it('has the settings update of Story 1.9', () => {
    expect(AuditAction.SETTINGS_UPDATE).toBe('SETTINGS_UPDATE');
    expect(AUDIT_ACTION_LABELS.SETTINGS_UPDATE).toBe('Sửa cấu hình');
  });

  it('has the staff actions of Story 1.10', () => {
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      STAFF_CREATE: 'Tạo nhân viên',
      STAFF_UPDATE: 'Sửa nhân viên',
      STAFF_ACTIVATE: 'Kích hoạt nhân viên',
      STAFF_DEACTIVATE: 'Tắt nhân viên',
      STAFF_PASSWORD_RESET: 'Reset mật khẩu nhân viên',
      STAFF_DELETE: 'Xóa nhân viên',
    });
  });

  it('has the plan actions of Story 2.3', () => {
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      PLAN_CREATE: 'Tạo gói',
      PLAN_UPDATE: 'Sửa gói',
      PLAN_ACTIVATE: 'Mở bán gói',
      PLAN_DEACTIVATE: 'Ngừng bán gói',
      PLAN_SET_DEFAULT_RENEWAL: 'Đặt gói mặc định khi gia hạn',
      PLAN_REORDER: 'Sắp xếp gói',
      PLAN_DELETE: 'Xóa gói',
    });
  });

  it('has the customer creation of Story 2.4', () => {
    expect(AuditAction.CUSTOMER_CREATE).toBe('CUSTOMER_CREATE');
    expect(AUDIT_ACTION_LABELS.CUSTOMER_CREATE).toBe('Tạo khách');
  });

  it('has the customer actions of Story 2.5', () => {
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      CUSTOMER_UPDATE: 'Sửa khách',
      CUSTOMER_LOCK: 'Khóa khách',
      CUSTOMER_UNLOCK: 'Mở khóa khách',
      CUSTOMER_PASSWORD_RESET: 'Reset mật khẩu khách',
      CUSTOMER_DELETE: 'Xóa khách',
    });
  });

  it('has the discount code actions of Story 2.6', () => {
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      DISCOUNT_CODE_CREATE: 'Tạo mã giảm giá',
      DISCOUNT_CODE_UPDATE: 'Sửa mã giảm giá',
      DISCOUNT_CODE_ACTIVATE: 'Bật mã giảm giá',
      DISCOUNT_CODE_DEACTIVATE: 'Tắt mã giảm giá',
      DISCOUNT_CODE_DELETE: 'Xóa mã giảm giá',
    });
  });

  it('has the order actions of Story 2.7', () => {
    expect(AuditAction).toMatchObject({
      ORDER_CREATE: 'ORDER_CREATE',
      ORDER_CANCEL: 'ORDER_CANCEL',
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      ORDER_CREATE: 'Tạo đơn',
      ORDER_CANCEL: 'Hủy đơn',
    });
  });
});

describe('AuditAction of Story 2.9', () => {
  it('has the order confirmation', () => {
    expect(AuditAction.ORDER_CONFIRM).toBe('ORDER_CONFIRM');
    expect(AUDIT_ACTION_LABELS.ORDER_CONFIRM).toBe('Xác nhận đã thu');
  });
});

describe('AuditAction of Story 2.11', () => {
  it('has the Admin tools: set expiry, transfer owner and void', () => {
    expect(AuditAction).toMatchObject({
      CUSTOMER_SET_EXPIRY: 'CUSTOMER_SET_EXPIRY',
      CUSTOMER_TRANSFER_OWNER: 'CUSTOMER_TRANSFER_OWNER',
      ORDER_VOID: 'ORDER_VOID',
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      CUSTOMER_SET_EXPIRY: 'Đặt hạn tùy chỉnh',
      CUSTOMER_TRANSFER_OWNER: 'Chuyển người phụ trách',
      ORDER_VOID: 'Hủy giao dịch',
    });
  });

  it('keeps them right after ORDER_CONFIRM', () => {
    const keys = Object.keys(AuditAction);
    const start = keys.indexOf('ORDER_CONFIRM');
    expect(keys.slice(start, start + 4)).toEqual([
      'ORDER_CONFIRM',
      'CUSTOMER_SET_EXPIRY',
      'CUSTOMER_TRANSFER_OWNER',
      'ORDER_VOID',
    ]);
  });
});

describe('AuditAction of Story 3.4', () => {
  it('has the app version actions', () => {
    expect(AuditAction).toMatchObject({
      APP_VERSION_CREATE: 'APP_VERSION_CREATE',
      APP_VERSION_UPDATE: 'APP_VERSION_UPDATE',
      APP_VERSION_DELETE: 'APP_VERSION_DELETE',
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      APP_VERSION_CREATE: 'Thêm phiên bản app',
      APP_VERSION_UPDATE: 'Sửa phiên bản app',
      APP_VERSION_DELETE: 'Xóa phiên bản app',
    });
  });
});

describe('AuditAction of Story 3.5', () => {
  it('has the announcement actions', () => {
    expect(AuditAction).toMatchObject({
      ANNOUNCEMENT_CREATE: 'ANNOUNCEMENT_CREATE',
      ANNOUNCEMENT_UPDATE: 'ANNOUNCEMENT_UPDATE',
      ANNOUNCEMENT_ACTIVATE: 'ANNOUNCEMENT_ACTIVATE',
      ANNOUNCEMENT_DEACTIVATE: 'ANNOUNCEMENT_DEACTIVATE',
      ANNOUNCEMENT_DELETE: 'ANNOUNCEMENT_DELETE',
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      ANNOUNCEMENT_CREATE: 'Tạo thông báo app',
      ANNOUNCEMENT_UPDATE: 'Sửa thông báo app',
      ANNOUNCEMENT_ACTIVATE: 'Bật thông báo app',
      ANNOUNCEMENT_DEACTIVATE: 'Tắt thông báo app',
      ANNOUNCEMENT_DELETE: 'Xóa thông báo app',
    });
  });
});

describe('AuditAction of Story 3.6', () => {
  it('has the password change of a customer in the software', () => {
    expect(AuditAction.CUSTOMER_PASSWORD_CHANGE).toBe('CUSTOMER_PASSWORD_CHANGE');
    expect(AUDIT_ACTION_LABELS.CUSTOMER_PASSWORD_CHANGE).toBe('Khách tự đổi mật khẩu');
  });
});

describe('AuditAction of Story 3.7', () => {
  it('has the device and session actions', () => {
    expect(AuditAction).toMatchObject({
      DEVICE_REVOKE: 'DEVICE_REVOKE',
      SESSION_REVOKE: 'SESSION_REVOKE',
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
      DEVICE_REVOKE: 'Gỡ máy',
      SESSION_REVOKE: 'Đá phiên',
    });
  });

  it('has the device and client session entity types', () => {
    expect(AuditEntityType).toMatchObject({ DEVICE: 'Device', CLIENT_SESSION: 'ClientSession' });
    expect(AUDIT_ENTITY_TYPE_LABELS.Device).toBe('Thiết bị');
    expect(AUDIT_ENTITY_TYPE_LABELS.ClientSession).toBe('Phiên phần mềm');
  });
});

describe('AuditAction of Story 7.1', () => {
  it('has the trash restore and purge actions of every type', () => {
    expect(AuditAction).toMatchObject({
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
    });
    expect(AUDIT_ACTION_LABELS).toMatchObject({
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
  });

  it('pins the full set of actions', () => {
    expect(Object.keys(AuditAction)).toHaveLength(56);
  });
});

describe('AUDIT_ACTION_LABELS', () => {
  it('has a non-empty label for every action and nothing else', () => {
    expect(Object.keys(AUDIT_ACTION_LABELS).sort()).toEqual(Object.values(AuditAction).sort());
    for (const action of Object.values(AuditAction)) {
      expect(AUDIT_ACTION_LABELS[action].trim()).not.toBe('');
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(AUDIT_ACTION_LABELS)).toBe(true);
  });
});

describe('AuditEntityType', () => {
  it('uses Prisma model names', () => {
    expect(AuditEntityType).toEqual({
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
    });
    expect(AUDIT_ENTITY_TYPE_LABELS.Setting).toBe('Cấu hình');
    expect(AUDIT_ENTITY_TYPE_LABELS.Plan).toBe('Gói');
    expect(AUDIT_ENTITY_TYPE_LABELS.Customer).toBe('Khách hàng');
    expect(AUDIT_ENTITY_TYPE_LABELS.DiscountCode).toBe('Mã giảm giá');
    expect(AUDIT_ENTITY_TYPE_LABELS.Order).toBe('Đơn hàng');
    expect(AUDIT_ENTITY_TYPE_LABELS.AppVersion).toBe('Phiên bản app');
    expect(AUDIT_ENTITY_TYPE_LABELS.Announcement).toBe('Thông báo app');
  });
});

describe('AUDIT_ENTITY_TYPE_LABELS', () => {
  it('has a non-empty label for every entity type and nothing else', () => {
    expect(Object.keys(AUDIT_ENTITY_TYPE_LABELS).sort()).toEqual(
      Object.values(AuditEntityType).sort(),
    );
    for (const entityType of Object.values(AuditEntityType)) {
      expect(AUDIT_ENTITY_TYPE_LABELS[entityType].trim()).not.toBe('');
    }
    expect(Object.isFrozen(AUDIT_ENTITY_TYPE_LABELS)).toBe(true);
  });
});
