import {
  ErrorCode,
  LICENSE_ANNOUNCEMENT_KEYS,
  LICENSE_PAYLOAD_KEYS,
  LICENSE_UPDATE_KEYS,
  type LicenseAnnouncement,
  type LicenseLoginRejectionStatus,
  LicenseStatus,
  type LicenseUpdateInfo,
} from '@license-system/shared';
import {
  type AppUpdateConfig,
  type BuildLicensePayloadInput,
  type LicenseCustomer,
  buildLicensePayload,
  buildLoginRejectionPayload,
  heartbeatMinutes,
  licenseStatus,
  licenseUpdate,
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

/** Khối `update` khi chưa cấu hình phiên bản. */
const NO_UPDATE: LicenseUpdateInfo = {
  required: false,
  available: false,
  latest: null,
  min: null,
  url: null,
  notes: null,
};
const URL_140 = 'https://example.com/app-1.4.0.dmg';
/** latest `1.4.0` (link, ghi chú), min `1.2.0`. */
const CONFIG: AppUpdateConfig = {
  latest: { version: '1.4.0', downloadUrl: URL_140, releaseNotes: 'Sửa lỗi xuất video.' },
  min: '1.2.0',
};

/** Hai thông báo đang hiệu lực như `AnnouncementsService.activeFor` trả (Story 3.5). */
const ANNOUNCEMENTS: LicenseAnnouncement[] = [
  {
    id: '9c4f0000-0000-4000-8000-000000000001',
    title: 'Bảo trì',
    content: 'Tối nay bảo trì.\nDự kiến 30 phút.',
    level: 'WARNING',
  },
  {
    id: '9c4f0000-0000-4000-8000-000000000002',
    title: 'Mẫu mới',
    content: 'Đã có 10 mẫu video mới.',
    level: 'INFO',
  },
];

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
    update: NO_UPDATE,
    announcements: [],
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
    expect(licenseStatus(customer(overrides), NOW, false)).toBe(expected);
  });

  // Ma trận 6 loại khách × updateRequired (architecture 8.1): UPDATE_REQUIRED đứng sau DELETED,
  // LOCKED, EXPIRED / PENDING_PAYMENT và trước TRIAL / ACTIVE.
  it.each<[string, Partial<LicenseCustomer>, LicenseStatus, LicenseStatus]>([
    ['in term', {}, 'ACTIVE', 'UPDATE_REQUIRED'],
    ['trial', { isTrial: true }, 'TRIAL', 'UPDATE_REQUIRED'],
    ['expired', { expiresAt: past }, 'EXPIRED', 'EXPIRED'],
    ['never activated', { expiresAt: null }, 'PENDING_PAYMENT', 'PENDING_PAYMENT'],
    ['locked', { locked: true, lockedReason: 'Nợ' }, 'LOCKED', 'LOCKED'],
    ['deleted', { deletedAt: past }, 'DELETED', 'DELETED'],
  ])('%s → %s without, %s with a required update', (_label, overrides, without, withUpdate) => {
    expect(licenseStatus(customer(overrides), NOW, false)).toBe(without);
    expect(licenseStatus(customer(overrides), NOW, true)).toBe(withUpdate);
  });
});

describe('licenseUpdate', () => {
  it('builds the 6 keys of architecture 8.1 in order', () => {
    const update = licenseUpdate('1.3.0', CONFIG);
    expect(Object.keys(update)).toEqual([...LICENSE_UPDATE_KEYS]);
    expect(update).toEqual({
      required: false,
      available: true,
      latest: '1.4.0',
      min: '1.2.0',
      url: URL_140,
      notes: 'Sửa lỗi xuất video.',
    });
  });

  it.each<[string, boolean, boolean]>([
    ['1.1.9', true, true],
    ['1.2.0', false, true],
    ['1.3.0', false, true],
    ['1.4.0', false, false],
    ['1.5.0', false, false],
    ['1.2.0-beta.1', true, true],
    ['1.4.0-rc.1', false, true],
    ['1.4.0+build.7', false, false],
  ])('app %s → required %s, available %s', (appVersion, required, available) => {
    expect(licenseUpdate(appVersion, CONFIG)).toMatchObject({ required, available });
  });

  it('compares semver, not strings: 1.10.0 is newer than 1.9.0', () => {
    const config: AppUpdateConfig = {
      latest: { version: '1.10.0', downloadUrl: URL_140, releaseNotes: null },
      min: '1.9.0',
    };
    expect(licenseUpdate('1.10.0', config)).toMatchObject({ required: false, available: false });
    expect(licenseUpdate('1.9.0', config)).toMatchObject({ required: false, available: true });
    expect(licenseUpdate('1.8.10', config)).toMatchObject({ required: true, available: true });
    expect(licenseUpdate('1.2.0', { latest: null, min: '1.10.0' }).required).toBe(true);
  });

  it('has no update when nothing is configured', () => {
    for (const appVersion of ['0.0.1', '1.2.0', '99.0.0']) {
      expect(licenseUpdate(appVersion, { latest: null, min: null })).toEqual(NO_UPDATE);
    }
  });

  it('can require a minimum without a latest version', () => {
    expect(licenseUpdate('1.1.0', { latest: null, min: '1.2.0' })).toEqual({
      ...NO_UPDATE,
      required: true,
      min: '1.2.0',
    });
  });

  it('keeps the latest number with a null link and notes when its row is gone', () => {
    expect(
      licenseUpdate('1.3.0', {
        latest: { version: '1.4.0', downloadUrl: null, releaseNotes: null },
        min: null,
      }),
    ).toEqual({ ...NO_UPDATE, available: true, latest: '1.4.0' });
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
      update: NO_UPDATE,
      announcements: [],
    });
  });

  it('carries the update block it is given, keys in order', () => {
    const update = licenseUpdate('1.3.0', CONFIG);
    const payload = build({}, { update });

    expect(payload).toMatchObject({ status: 'ACTIVE', update });
    expect(Object.keys(payload.update)).toEqual([...LICENSE_UPDATE_KEYS]);
    const json = JSON.stringify(payload);
    expect(json).toContain(
      `"update":{"required":false,"available":true,"latest":"1.4.0","min":"1.2.0","url":"${URL_140}","notes":"Sửa lỗi xuất video."}`,
    );
  });

  it('carries the announcements it is given as is, keys in order (Story 3.5)', () => {
    const payload = build({}, { announcements: ANNOUNCEMENTS });

    expect(payload.announcements).toBe(ANNOUNCEMENTS);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    for (const item of payload.announcements) {
      expect(Object.keys(item)).toEqual([...LICENSE_ANNOUNCEMENT_KEYS]);
    }
    const json = JSON.stringify(payload);
    expect(json).toContain(
      '"announcements":[{"id":"9c4f0000-0000-4000-8000-000000000001","title":"Bảo trì","content":"Tối nay bảo trì.\\nDự kiến 30 phút.","level":"WARNING"},',
    );
    expect(json.endsWith('"level":"INFO"}]}')).toBe(true);
  });

  it('carries the announcements whatever the status', () => {
    const past = new Date(NOW.getTime() - SECOND);
    for (const c of [
      { expiresAt: past },
      { expiresAt: null },
      { locked: true, lockedReason: 'Nợ' },
      { deletedAt: past },
    ]) {
      expect(build(c, { announcements: ANNOUNCEMENTS }).announcements).toEqual(ANNOUNCEMENTS);
    }
  });

  it('gives UPDATE_REQUIRED without offline validity when the app is older than the minimum', () => {
    const update = licenseUpdate('1.1.9', CONFIG);
    for (const isTrial of [false, true]) {
      expect(build({ isTrial }, { update })).toMatchObject({
        status: 'UPDATE_REQUIRED',
        reason: null,
        expiresAt: '2026-12-20T16:59:59.000Z',
        daysLeft: 10,
        offlineValidUntil: null,
        update: { required: true, available: true, latest: '1.4.0', min: '1.2.0' },
      });
    }
  });

  it('keeps EXPIRED, PENDING_PAYMENT, LOCKED, DELETED with a required update', () => {
    const update = licenseUpdate('1.1.9', CONFIG);
    const past = new Date(NOW.getTime() - SECOND);
    expect(build({ expiresAt: past }, { update })).toMatchObject({
      status: 'EXPIRED',
      update: { required: true },
    });
    expect(build({ expiresAt: null }, { update }).status).toBe('PENDING_PAYMENT');
    expect(build({ locked: true, lockedReason: 'Nợ' }, { update })).toMatchObject({
      status: 'LOCKED',
      reason: 'Nợ',
    });
    expect(build({ deletedAt: past }, { update }).status).toBe('DELETED');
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

describe('buildLoginRejectionPayload', () => {
  function reject(c: Partial<LicenseCustomer>, status: LicenseLoginRejectionStatus) {
    return buildLoginRejectionPayload(
      {
        customer: customer(c),
        fingerprint: SESSION.fingerprint,
        license: LICENSE,
        now: NOW,
        nonce: NONCE,
        update: NO_UPDATE,
        announcements: [],
      },
      status,
    );
  }

  const deleted = { deletedAt: new Date(NOW.getTime() - HOUR) };
  const locked = { locked: true, lockedReason: 'Nợ tiền' };

  it.each<[LicenseLoginRejectionStatus, Partial<LicenseCustomer>]>([
    ['DELETED', deleted],
    ['LOCKED', locked],
    ['DEVICE_LIMIT', {}],
    ['TRIAL_USED_ON_DEVICE', { isTrial: true }],
  ])(
    'builds %s with the 17 keys of 8.1 in order, no session, device or offline validity',
    (status, c) => {
      const payload = reject(c, status);

      expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
      const json = JSON.stringify(payload);
      const positions = LICENSE_PAYLOAD_KEYS.map((key) => json.indexOf(`"${key}":`));
      expect([...positions].sort((a, b) => a - b)).toEqual(positions);
      expect(payload).toMatchObject({
        v: 1,
        status,
        customerId: '6f1c0000-0000-4000-8000-000000000002',
        customerCode: 'KH000123',
        deviceId: null,
        fingerprint: SESSION.fingerprint,
        sessionId: null,
        serverTime: NOW.toISOString(),
        offlineValidUntil: null,
        heartbeatSec: 300,
        nonce: NONCE,
        update: NO_UPDATE,
        announcements: [],
      });
      // Mỗi trạng thái từ chối cũng là mã lỗi của lần từ chối đó.
      expect(ErrorCode[status]).toBe(status);
    },
  );

  it('keeps the update block and announcements it is given, with its status as the error code', () => {
    const update = licenseUpdate('1.1.9', CONFIG);
    for (const status of ['DELETED', 'LOCKED', 'DEVICE_LIMIT', 'TRIAL_USED_ON_DEVICE'] as const) {
      const payload = buildLoginRejectionPayload(
        {
          customer: customer(),
          fingerprint: SESSION.fingerprint,
          license: LICENSE,
          now: NOW,
          nonce: NONCE,
          update,
          announcements: ANNOUNCEMENTS,
        },
        status,
      );
      expect(payload).toMatchObject({ status, offlineValidUntil: null, update });
      expect(Object.keys(payload.update)).toEqual([...LICENSE_UPDATE_KEYS]);
      expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
      expect(payload.announcements).toBe(ANNOUNCEMENTS);
    }
  });

  it('carries the lock reason only with LOCKED', () => {
    expect(reject(locked, 'LOCKED').reason).toBe('Nợ tiền');
    expect(reject({ ...deleted, ...locked }, 'DELETED').reason).toBeNull();
    expect(reject(locked, 'DEVICE_LIMIT').reason).toBeNull();
    expect(reject({ ...locked, isTrial: true }, 'TRIAL_USED_ON_DEVICE').reason).toBeNull();
  });

  it('keeps expiresAt, daysLeft and warn of a customer still in term (DEVICE_LIMIT)', () => {
    expect(reject({}, 'DEVICE_LIMIT')).toMatchObject({
      status: 'DEVICE_LIMIT',
      expiresAt: '2026-12-20T16:59:59.000Z',
      daysLeft: 10,
      warn: false,
      offlineValidUntil: null,
    });
    expect(reject({ expiresAt: endOfVnDayPlus(1) }, 'DEVICE_LIMIT')).toMatchObject({
      daysLeft: 1,
      warn: true,
    });
  });

  it('has null expiresAt and daysLeft for a customer never activated', () => {
    expect(reject({ expiresAt: null }, 'DEVICE_LIMIT')).toMatchObject({
      expiresAt: null,
      daysLeft: null,
      warn: false,
    });
  });

  it('never carries a status of check or heartbeat', () => {
    for (const status of ['DELETED', 'LOCKED', 'DEVICE_LIMIT', 'TRIAL_USED_ON_DEVICE'] as const) {
      expect(reject({}, status).status).toBe(status);
      expect(reject({}, status).status).not.toBe(LicenseStatus.ACTIVE);
    }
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
