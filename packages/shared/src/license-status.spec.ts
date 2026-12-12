import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type AnnouncementLevel,
  CustomerStatus,
  ErrorCode,
  LICENSE_ANNOUNCEMENT_KEYS,
  LICENSE_PAYLOAD_KEYS,
  LICENSE_PAYLOAD_VERSION,
  LICENSE_UPDATE_KEYS,
  type LicenseAnnouncement,
  type LicenseLoginRejectionStatus,
  type LicensePayloadV1,
  LicenseStatus,
  type LicenseUpdateInfo,
} from './index';

describe('LicenseStatus', () => {
  it('has exactly the nine statuses of architecture 8.1 (two only for login errors), values equal to keys', () => {
    expect(Object.keys(LicenseStatus)).toEqual([
      'ACTIVE',
      'TRIAL',
      'EXPIRED',
      'PENDING_PAYMENT',
      'LOCKED',
      'DELETED',
      'UPDATE_REQUIRED',
      'DEVICE_LIMIT',
      'TRIAL_USED_ON_DEVICE',
    ]);
    for (const [key, value] of Object.entries(LicenseStatus)) {
      expect(value).toBe(key);
    }
  });

  it('names each login rejection status after its error code', () => {
    expectTypeOf<LicenseLoginRejectionStatus>().toEqualTypeOf<
      'LOCKED' | 'DELETED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE'
    >();
    expectTypeOf<LicenseLoginRejectionStatus>().toExtend<ErrorCode>();
    for (const status of ['LOCKED', 'DELETED', 'DEVICE_LIMIT', 'TRIAL_USED_ON_DEVICE'] as const) {
      expect(LicenseStatus[status]).toBe(ErrorCode[status]);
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

  it('always has an update object (Story 3.4), never null', () => {
    expectTypeOf<LicensePayloadV1['update']>().toEqualTypeOf<LicenseUpdateInfo>();
  });

  it('lists the 6 update keys in the order of architecture 8.1', () => {
    expect(LICENSE_UPDATE_KEYS).toEqual(['required', 'available', 'latest', 'min', 'url', 'notes']);
    expectTypeOf<(typeof LICENSE_UPDATE_KEYS)[number]>().toEqualTypeOf<keyof LicenseUpdateInfo>();
  });

  it('lists the 4 announcement keys in the order of architecture 8.1 (Story 3.5)', () => {
    expect(LICENSE_ANNOUNCEMENT_KEYS).toEqual(['id', 'title', 'content', 'level']);
    expectTypeOf<(typeof LICENSE_ANNOUNCEMENT_KEYS)[number]>().toEqualTypeOf<
      keyof LicenseAnnouncement
    >();
    expectTypeOf<LicenseAnnouncement['level']>().toEqualTypeOf<AnnouncementLevel>();
    expectTypeOf<LicensePayloadV1['announcements']>().toEqualTypeOf<LicenseAnnouncement[]>();
  });
});
