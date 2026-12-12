import { LICENSE_PAYLOAD_KEYS, LicenseStatus } from '@license-system/shared';
import {
  type BuildLicensePayloadInput,
  type LicenseCustomer,
  buildLicensePayload,
  heartbeatMinutes,
  licenseStatus,
} from './license-payload';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** 2026-12-10 12:00 giờ VN (05:00 UTC). */
const NOW = new Date('2026-12-10T05:00:00.000Z');
/** 23:59:59 giờ VN của ngày VN `NOW` + `days`. */
function endOfVnDayPlus(days: number): Date {
  return new Date(Date.UTC(2026, 11, 10 + days, 16, 59, 59));
}

const LICENSE = { warnDays: 2, offlineGraceHours: 24, heartbeatIntervalMinutes: 5 };
const SESSION = {
  sessionId: 'c0de0000-0000-4000-8000-000000000001',
  deviceId: 'a3b90000-0000-4000-8000-000000000003',
  fingerprint: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
};
const NONCE = 'AAECAwQFBgcICQoLDA0ODw';

function customer(overrides: Partial<LicenseCustomer> = {}): LicenseCustomer {
  return {
    id: '6f1c0000-0000-4000-8000-000000000002',
    code: 'KH000123',
    deletedAt: null,
    locked: false,
    lockedReason: null,
    expiresAt: endOfVnDayPlus(10),
    isTrial: false,
    ...overrides,
  };
}

function build(
  c: Partial<LicenseCustomer> = {},
  overrides: Partial<Omit<BuildLicensePayloadInput, 'customer'>> = {},
) {
  return buildLicensePayload({
    customer: customer(c),
    session: SESSION,
    license: LICENSE,
    now: NOW,
    nonce: NONCE,
    ...overrides,
  });
}

describe('licenseStatus', () => {
  const past = new Date(NOW.getTime() - SECOND);

  it.each<[string, LicenseStatus, Partial<LicenseCustomer>]>([
    ['deleted and locked', 'DELETED', { deletedAt: past, locked: true, lockedReason: 'Nợ' }],
    ['deleted, locked and expired', 'DELETED', { deletedAt: past, locked: true, expiresAt: past }],
    ['deleted and never activated', 'DELETED', { deletedAt: past, expiresAt: null }],
    ['locked and expired', 'LOCKED', { locked: true, lockedReason: 'Nợ', expiresAt: past }],
    ['locked and never activated', 'LOCKED', { locked: true, expiresAt: null }],
    ['locked trial', 'LOCKED', { locked: true, isTrial: true }],
    ['expired 1 second ago', 'EXPIRED', { expiresAt: past }],
    ['expiring exactly now', 'EXPIRED', { expiresAt: NOW }],
    ['expired trial', 'EXPIRED', { expiresAt: past, isTrial: true }],
    ['never activated', 'PENDING_PAYMENT', { expiresAt: null }],
    ['active 1 ms more', 'ACTIVE', { expiresAt: new Date(NOW.getTime() + 1) }],
    ['active', 'ACTIVE', {}],
    ['trial', 'TRIAL', { isTrial: true }],
    ['trial expiring within warnDays', 'TRIAL', { isTrial: true, expiresAt: endOfVnDayPlus(1) }],
  ])('%s → %s', (_label, expected, overrides) => {
    expect(licenseStatus(customer(overrides), NOW)).toBe(expected);
  });
});

describe('buildLicensePayload', () => {
  it('builds the 17 keys of architecture 8.1 in order', () => {
    const payload = build();

    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    expect(payload).toEqual({
      v: 1,
      status: 'ACTIVE',
      reason: null,
      customerId: '6f1c0000-0000-4000-8000-000000000002',
      customerCode: 'KH000123',
      deviceId: SESSION.deviceId,
      fingerprint: SESSION.fingerprint,
      sessionId: SESSION.sessionId,
      expiresAt: '2026-12-20T16:59:59.000Z',
      daysLeft: 10,
      warn: false,
      serverTime: '2026-12-10T05:00:00.000Z',
      offlineValidUntil: '2026-12-11T05:00:00.000Z',
      heartbeatSec: 300,
      nonce: NONCE,
      update: null,
      announcements: [],
    });
  });

  it('keeps the key order in the signed JSON', () => {
    const json = JSON.stringify(build());
    const positions = LICENSE_PAYLOAD_KEYS.map((key) => json.indexOf(`"${key}":`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('derives heartbeatSec from heartbeatIntervalMinutes', () => {
    expect(build({}, { license: { ...LICENSE, heartbeatIntervalMinutes: 3 } }).heartbeatSec).toBe(
      180,
    );
  });

  describe('offlineValidUntil', () => {
    it('is now + offlineGraceHours when the expiry is further away', () => {
      expect(build().offlineValidUntil).toBe(new Date(NOW.getTime() + 24 * HOUR).toISOString());
    });

    it('is the expiry when it comes before now + offlineGraceHours', () => {
      const expiresAt = new Date(NOW.getTime() + 3 * HOUR);
      expect(build({ expiresAt }).offlineValidUntil).toBe(expiresAt.toISOString());
    });

    it('is now with offlineGraceHours 0', () => {
      const payload = build({}, { license: { ...LICENSE, offlineGraceHours: 0 } });
      expect(payload.offlineValidUntil).toBe(payload.serverTime);
    });

    it('is set for a trial', () => {
      expect(build({ isTrial: true }).offlineValidUntil).toBe('2026-12-11T05:00:00.000Z');
    });

    it.each<[string, Partial<LicenseCustomer>]>([
      ['expired', { expiresAt: new Date(NOW.getTime() - SECOND) }],
      ['never activated', { expiresAt: null }],
      ['locked', { locked: true, lockedReason: 'Nợ' }],
      ['deleted', { deletedAt: new Date(NOW.getTime() - HOUR) }],
    ])('is null when %s', (_label, overrides) => {
      expect(build(overrides).offlineValidUntil).toBeNull();
    });
  });

  describe('status, reason, daysLeft and warn', () => {
    it('DELETED wins over LOCKED, without a reason', () => {
      const payload = build({ deletedAt: NOW, locked: true, lockedReason: 'Nợ tiền' });
      expect(payload).toMatchObject({ status: 'DELETED', reason: null });
    });

    it('LOCKED wins over EXPIRED and carries the lock reason', () => {
      const payload = build({
        locked: true,
        lockedReason: 'Nợ tiền',
        expiresAt: new Date(NOW.getTime() - HOUR),
      });
      expect(payload).toMatchObject({ status: 'LOCKED', reason: 'Nợ tiền' });
    });

    it('EXPIRED 1 second after the expiry, with daysLeft 0', () => {
      const payload = build({ expiresAt: new Date(NOW.getTime() - SECOND) });
      expect(payload).toMatchObject({ status: 'EXPIRED', reason: null, daysLeft: 0, warn: true });
    });

    it('PENDING_PAYMENT has null expiresAt and daysLeft, warn false', () => {
      expect(build({ expiresAt: null })).toMatchObject({
        status: 'PENDING_PAYMENT',
        expiresAt: null,
        daysLeft: null,
        warn: false,
      });
    });

    it('TRIAL with 1 day left and warnDays 2 warns', () => {
      expect(build({ isTrial: true, expiresAt: endOfVnDayPlus(1) })).toMatchObject({
        status: 'TRIAL',
        daysLeft: 1,
        warn: true,
      });
    });

    it('warns exactly at warnDays, not one day before', () => {
      expect(build({ expiresAt: endOfVnDayPlus(2) })).toMatchObject({ daysLeft: 2, warn: true });
      expect(build({ expiresAt: endOfVnDayPlus(3) })).toMatchObject({ daysLeft: 3, warn: false });
    });

    it('never returns EXPIRING_SOON', () => {
      for (const days of [0, 1, 2]) {
        expect(build({ expiresAt: endOfVnDayPlus(days) }).status).toBe('ACTIVE');
      }
    });
  });
});

describe('heartbeatMinutes', () => {
  const at = (msBefore: number) => new Date(NOW.getTime() - msBefore);

  it.each<[string, number, number]>([
    ['exactly one interval', 5, 5 * MINUTE],
    ['3 hours, capped at 2 × interval', 10, 3 * HOUR],
    ['2 days, capped at 2 × interval', 10, 48 * HOUR],
    ['exactly 2 × interval', 10, 10 * MINUTE],
    ['2 min 29 s, rounded down', 2, 2 * MINUTE + 29 * SECOND],
    ['2 min 30 s, rounded up', 3, 2 * MINUTE + 30 * SECOND],
    ['29 s', 0, 29 * SECOND],
    ['0', 0, 0],
    ['a last heartbeat in the future', 0, -5 * MINUTE],
  ])('%s → %i min', (_label, minutes, msBefore) => {
    expect(heartbeatMinutes(at(msBefore), NOW, 5)).toBe(minutes);
  });

  it('caps at 2 × the configured interval', () => {
    expect(heartbeatMinutes(at(HOUR), NOW, 3)).toBe(6);
    expect(heartbeatMinutes(at(HOUR), NOW, 10)).toBe(20);
  });
});
