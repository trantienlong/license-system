import { AdminRole } from '@license-system/shared';
import { describe, expect, it } from 'vitest';

describe('@license-system/shared from admin', () => {
  it('exposes AdminRole', () => {
    expect(AdminRole).toEqual({ ADMIN: 'ADMIN', STAFF: 'STAFF' });
  });
});
