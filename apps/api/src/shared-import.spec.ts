import { AdminRole } from '@license-system/shared';

describe('@license-system/shared from api', () => {
  it('exposes AdminRole', () => {
    expect(AdminRole).toEqual({ ADMIN: 'ADMIN', STAFF: 'STAFF' });
  });
});
