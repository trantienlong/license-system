import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CustomerStatus,
  LICENSE_PAYLOAD_KEYS,
  LICENSE_PAYLOAD_VERSION,
  type LicensePayloadV1,
  LicenseStatus,
} from './index';

describe('LicenseStatus', () => {
  it('has exactly the seven statuses of architecture 8.1, values equal to keys', () => {
    expect(Object.keys(LicenseStatus)).toEqual([
      'ACTIVE',
      'TRIAL',
      'EXPIRED',
      'PENDING_PAYMENT',
      'LOCKED',
      'DELETED',
      'UPDATE_REQUIRED',
    ]);
    for (const [key, value] of Object.entries(LicenseStatus)) {
      expect(value).toBe(key);
    }
  });

  it('never has the web admin status EXPIRING_SOON', () => {
    expect(Object.values(LicenseStatus)).not.toContain(CustomerStatus.EXPIRING_SOON);
  });
});

describe('payload v1', () => {
  it('is version 1', () => {
    expect(LICENSE_PAYLOAD_VERSION).toBe(1);
  });

  it('lists the 17 keys in the order of architecture 8.1', () => {
    expect(LICENSE_PAYLOAD_KEYS).toEqual([
      'v',
      'status',
      'reason',
      'customerId',
      'customerCode',
      'deviceId',
      'fingerprint',
      'sessionId',
      'expiresAt',
      'daysLeft',
      'warn',
      'serverTime',
      'offlineValidUntil',
      'heartbeatSec',
      'nonce',
      'update',
      'announcements',
    ]);
    expect(new Set(LICENSE_PAYLOAD_KEYS).size).toBe(17);
  });

  it('covers every key of LicensePayloadV1', () => {
    expectTypeOf<(typeof LICENSE_PAYLOAD_KEYS)[number]>().toEqualTypeOf<keyof LicensePayloadV1>();
  });
});
