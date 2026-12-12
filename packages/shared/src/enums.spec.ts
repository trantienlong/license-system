import { describe, expect, it } from 'vitest';
import {
  AdminRole,
  AnnouncementLevel,
  AnnouncementTarget,
  CustomerStatus,
  DiscountType,
  DurationUnit,
  NOTIFICATION_TYPE_LABELS,
  NotificationType,
  OrderStatus,
  OrderType,
  PaymentMethod,
  SessionPolicy,
} from './index';

describe('AdminRole', () => {
  it('has exactly ADMIN and STAFF, with values equal to keys', () => {
    expect(AdminRole).toEqual({ ADMIN: 'ADMIN', STAFF: 'STAFF' });
  });

  it('is usable as a type', () => {
    const role: AdminRole = AdminRole.STAFF;
    expect(Object.values(AdminRole)).toContain(role);
  });
});

describe('CustomerStatus', () => {
  it('has exactly the seven display statuses, with values equal to keys', () => {
    expect(CustomerStatus).toEqual({
      ACTIVE: 'ACTIVE',
      TRIAL: 'TRIAL',
      EXPIRING_SOON: 'EXPIRING_SOON',
      EXPIRED: 'EXPIRED',
      LOCKED: 'LOCKED',
      PENDING_PAYMENT: 'PENDING_PAYMENT',
      DELETED: 'DELETED',
    });
  });

  it('is usable as a type', () => {
    const status: CustomerStatus = CustomerStatus.EXPIRING_SOON;
    expect(Object.values(CustomerStatus)).toContain(status);
  });
});

describe('DurationUnit', () => {
  it('has exactly DAY, MONTH and YEAR, with values equal to keys', () => {
    expect(DurationUnit).toEqual({ DAY: 'DAY', MONTH: 'MONTH', YEAR: 'YEAR' });
  });

  it('is usable as a type', () => {
    const unit: DurationUnit = DurationUnit.MONTH;
    expect(Object.values(DurationUnit)).toContain(unit);
  });
});

describe('SessionPolicy', () => {
  it('has exactly KICK_OLD and REJECT_NEW, with values equal to keys', () => {
    expect(SessionPolicy).toEqual({ KICK_OLD: 'KICK_OLD', REJECT_NEW: 'REJECT_NEW' });
  });

  it('is usable as a type', () => {
    const policy: SessionPolicy = SessionPolicy.REJECT_NEW;
    expect(Object.values(SessionPolicy)).toContain(policy);
  });
});

describe('DiscountType', () => {
  it('has exactly PERCENT and FIXED, with values equal to keys', () => {
    expect(DiscountType).toEqual({ PERCENT: 'PERCENT', FIXED: 'FIXED' });
  });

  it('is usable as a type', () => {
    const type: DiscountType = DiscountType.FIXED;
    expect(Object.values(DiscountType)).toContain(type);
  });
});

describe('OrderType', () => {
  it('has exactly NEW and RENEWAL, with values equal to keys', () => {
    expect(OrderType).toEqual({ NEW: 'NEW', RENEWAL: 'RENEWAL' });
  });

  it('is usable as a type', () => {
    const type: OrderType = OrderType.RENEWAL;
    expect(Object.values(OrderType)).toContain(type);
  });
});

describe('OrderStatus', () => {
  it('has exactly PENDING, COMPLETED, CANCELLED and VOIDED, with values equal to keys', () => {
    expect(OrderStatus).toEqual({
      PENDING: 'PENDING',
      COMPLETED: 'COMPLETED',
      CANCELLED: 'CANCELLED',
      VOIDED: 'VOIDED',
    });
  });

  it('is usable as a type', () => {
    const status: OrderStatus = OrderStatus.CANCELLED;
    expect(Object.values(OrderStatus)).toContain(status);
  });
});

describe('PaymentMethod', () => {
  it('has exactly BANK_TRANSFER and CASH, with values equal to keys', () => {
    expect(PaymentMethod).toEqual({ BANK_TRANSFER: 'BANK_TRANSFER', CASH: 'CASH' });
  });

  it('is usable as a type', () => {
    const method: PaymentMethod = PaymentMethod.CASH;
    expect(Object.values(PaymentMethod)).toContain(method);
  });
});

describe('AnnouncementLevel', () => {
  it('has exactly INFO and WARNING, with values equal to keys', () => {
    expect(AnnouncementLevel).toEqual({ INFO: 'INFO', WARNING: 'WARNING' });
  });

  it('is usable as a type', () => {
    const level: AnnouncementLevel = AnnouncementLevel.WARNING;
    expect(Object.values(AnnouncementLevel)).toContain(level);
  });
});

describe('AnnouncementTarget', () => {
  it('has exactly ALL, PLAN and OWNER, with values equal to keys', () => {
    expect(AnnouncementTarget).toEqual({ ALL: 'ALL', PLAN: 'PLAN', OWNER: 'OWNER' });
  });

  it('is usable as a type', () => {
    const target: AnnouncementTarget = AnnouncementTarget.OWNER;
    expect(Object.values(AnnouncementTarget)).toContain(target);
  });
});

describe('NotificationType', () => {
  it('has exactly the five Prisma values, with values equal to keys', () => {
    expect(NotificationType).toEqual({
      EXPIRING_SOON: 'EXPIRING_SOON',
      EXPIRED: 'EXPIRED',
      ORDER_COMPLETED_BY_STAFF: 'ORDER_COMPLETED_BY_STAFF',
      ORDER_PENDING_LONG: 'ORDER_PENDING_LONG',
      SYSTEM: 'SYSTEM',
    });
  });

  it('is usable as a type', () => {
    const type: NotificationType = NotificationType.EXPIRED;
    expect(Object.values(NotificationType)).toContain(type);
  });

  it('has a frozen, non-empty Vietnamese label for every type', () => {
    expect(Object.keys(NOTIFICATION_TYPE_LABELS).sort()).toEqual(
      Object.values(NotificationType).sort(),
    );
    for (const type of Object.values(NotificationType)) {
      expect(NOTIFICATION_TYPE_LABELS[type].trim()).not.toBe('');
    }
    expect(NOTIFICATION_TYPE_LABELS.EXPIRING_SOON).toBe('Sắp hết hạn');
    expect(Object.isFrozen(NOTIFICATION_TYPE_LABELS)).toBe(true);
  });
});
