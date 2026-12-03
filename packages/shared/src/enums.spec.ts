import { describe, expect, it } from 'vitest';
import { AdminRole } from './index';

describe('AdminRole', () => {
  it('has exactly ADMIN and STAFF, with values equal to keys', () => {
    expect(AdminRole).toEqual({ ADMIN: 'ADMIN', STAFF: 'STAFF' });
  });

  it('is usable as a type', () => {
    const role: AdminRole = AdminRole.STAFF;
    expect(Object.values(AdminRole)).toContain(role);
  });
});
