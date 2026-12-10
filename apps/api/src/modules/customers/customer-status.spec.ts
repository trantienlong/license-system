import { CustomerStatus } from '@license-system/shared';
import { customerStatus, type CustomerStatusFields } from './customer-status';

/** 08/01/2027 10:00 giờ VN. */
const NOW = new Date('2027-01-08T03:00:00.000Z');
const WARN_DAYS = 2;

/** 23:59:59 giờ VN của ngày `dd`/01/2027. */
function endOfJanuary(day: number): Date {
  return new Date(`2027-01-${String(day).padStart(2, '0')}T16:59:59.000Z`);
}

function customer(overrides: Partial<CustomerStatusFields> = {}): CustomerStatusFields {
  return {
    deletedAt: null,
    locked: false,
    expiresAt: endOfJanuary(18),
    isTrial: false,
    ...overrides,
  };
}

describe('customerStatus', () => {
  it('gives the eight statuses of story 2.1 criterion 6 in order (warnDays = 2)', () => {
    const customers = [
      customer({ deletedAt: new Date('2027-01-07T03:00:00.000Z') }),
      customer({ locked: true }),
      customer({ expiresAt: null }),
      customer({ expiresAt: endOfJanuary(5) }),
      customer({ expiresAt: endOfJanuary(10) }),
      customer({ expiresAt: endOfJanuary(9), isTrial: true }),
      customer({ expiresAt: endOfJanuary(11), isTrial: true }),
      customer({ expiresAt: endOfJanuary(18) }),
    ];
    expect(customers.map((c) => customerStatus(c, NOW, WARN_DAYS))).toEqual([
      CustomerStatus.DELETED,
      CustomerStatus.LOCKED,
      CustomerStatus.PENDING_PAYMENT,
      CustomerStatus.EXPIRED,
      CustomerStatus.EXPIRING_SOON,
      CustomerStatus.EXPIRING_SOON,
      CustomerStatus.TRIAL,
      CustomerStatus.ACTIVE,
    ]);
  });

  it.each<[string, Partial<CustomerStatusFields>, CustomerStatus]>([
    [
      'deleted and locked',
      { deletedAt: new Date('2027-01-07T03:00:00.000Z'), locked: true },
      CustomerStatus.DELETED,
    ],
    ['deleted and pending payment', { deletedAt: NOW, expiresAt: null }, CustomerStatus.DELETED],
    ['locked and expired', { locked: true, expiresAt: endOfJanuary(5) }, CustomerStatus.LOCKED],
    ['locked and pending payment', { locked: true, expiresAt: null }, CustomerStatus.LOCKED],
    ['pending payment trial', { expiresAt: null, isTrial: true }, CustomerStatus.PENDING_PAYMENT],
    ['expired trial', { expiresAt: endOfJanuary(5), isTrial: true }, CustomerStatus.EXPIRED],
    ['paid, 3 days left', { expiresAt: endOfJanuary(11) }, CustomerStatus.ACTIVE],
    ['paid, expiring later today', { expiresAt: endOfJanuary(8) }, CustomerStatus.EXPIRING_SOON],
    ['expiry equal to now', { expiresAt: NOW }, CustomerStatus.EXPIRED],
  ])('%s', (_label, overrides, expected) => {
    expect(customerStatus(customer(overrides), NOW, WARN_DAYS)).toBe(expected);
  });

  describe('around the expiry 10/01 23:59:59 VN', () => {
    const expiresAt = endOfJanuary(10);

    it.each<[string, string, boolean, CustomerStatus]>([
      ['1 ms before the expiry', '2027-01-10T16:59:58.999Z', false, CustomerStatus.EXPIRING_SOON],
      [
        '1 ms before the expiry (trial)',
        '2027-01-10T16:59:58.999Z',
        true,
        CustomerStatus.EXPIRING_SOON,
      ],
      ['exactly at the expiry', '2027-01-10T16:59:59.000Z', false, CustomerStatus.EXPIRED],
      ['1 ms after the expiry', '2027-01-10T16:59:59.001Z', false, CustomerStatus.EXPIRED],
      ['at 11/01 00:00:00 VN', '2027-01-10T17:00:00.000Z', true, CustomerStatus.EXPIRED],
    ])('%s', (_label, now, isTrial, expected) => {
      expect(customerStatus(customer({ expiresAt, isTrial }), new Date(now), WARN_DAYS)).toBe(
        expected,
      );
    });
  });

  it('counts calendar days in VN time against warnDays', () => {
    // 3 ngày còn lại lúc 08/01 00:00 VN, vẫn 3 ngày lúc 08/01 23:59:59.999 VN.
    const c = customer({ expiresAt: endOfJanuary(11) });
    expect(customerStatus(c, new Date('2027-01-07T17:00:00.000Z'), WARN_DAYS)).toBe(
      CustomerStatus.ACTIVE,
    );
    expect(customerStatus(c, new Date('2027-01-08T16:59:59.999Z'), WARN_DAYS)).toBe(
      CustomerStatus.ACTIVE,
    );
    // 09/01 00:00 VN: còn 2 ngày.
    expect(customerStatus(c, new Date('2027-01-08T17:00:00.000Z'), WARN_DAYS)).toBe(
      CustomerStatus.EXPIRING_SOON,
    );
  });

  it('follows warnDays', () => {
    const c = customer({ expiresAt: endOfJanuary(9), isTrial: true });
    expect(customerStatus(c, NOW, 0)).toBe(CustomerStatus.TRIAL);
    expect(customerStatus(c, NOW, 1)).toBe(CustomerStatus.EXPIRING_SOON);
  });
});
