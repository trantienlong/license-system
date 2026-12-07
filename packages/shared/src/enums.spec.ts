import { describe, expect, it } from 'vitest';
import { AdminRole, CustomerStatus } from './index';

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
