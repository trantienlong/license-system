import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  APP_VERSION_MAX_LENGTH,
  APP_VERSION_MESSAGE,
  APP_VERSION_TOO_LONG_MESSAGE,
  CLIENT_HEADER,
  CLIENT_NONCE_MESSAGE,
  CLIENT_NONCE_PATTERN,
  FINGERPRINT_MESSAGE,
  FINGERPRINT_PATTERN,
  appVersionSchema,
  fingerprintSchema,
  licenseCheckSchema,
} from '../index';

const FINGERPRINT = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

function messages(
  schema: { safeParse(input: unknown): { error?: { issues: { message: string }[] } } },
  input: unknown,
): string[] {
  return (schema.safeParse(input).error?.issues ?? []).map((issue) => issue.message);
}

describe('CLIENT_HEADER', () => {
  it('names the two headers of architecture 7.2', () => {
    expect(CLIENT_HEADER).toEqual({
      FINGERPRINT: 'X-Device-Fingerprint',
      APP_VERSION: 'X-App-Version',
    });
  });
});

describe('fingerprintSchema', () => {
  it('accepts 64 lowercase hex characters, unchanged', () => {
    expect(FINGERPRINT_PATTERN.test(FINGERPRINT)).toBe(true);
    expect(fingerprintSchema.parse(FINGERPRINT)).toBe(FINGERPRINT);
  });

  it.each([
    ['uppercase hex', FINGERPRINT.toUpperCase()],
    ['63 characters', FINGERPRINT.slice(1)],
    ['65 characters', `${FINGERPRINT}a`],
    ['a non-hex character', `${FINGERPRINT.slice(1)}g`],
    ['surrounding spaces', ` ${FINGERPRINT.slice(2)} `],
    ['an empty string', ''],
    ['a missing value', undefined],
    ['a number', 123],
  ])('rejects %s with the Vietnamese message', (_label, input) => {
    expect(messages(fingerprintSchema, input)).toEqual([FINGERPRINT_MESSAGE]);
  });
});

describe('appVersionSchema', () => {
  it.each(['1.2.0', '0.0.1', '1.2.0-beta.1', '1.2.0-rc.1+build.5', '10.20.30'])(
    'accepts %s',
    (version) => {
      expect(appVersionSchema.parse(version)).toBe(version);
    },
  );

  it.each(['1.2', 'v1.2.0', '01.2.0', '1.02.0', '1.2.0-', '1.2.0-01', ' 1.2.0', '', 'abc'])(
    'rejects %j',
    (version) => {
      expect(messages(appVersionSchema, version)).toEqual([APP_VERSION_MESSAGE]);
    },
  );

  it('rejects a missing value', () => {
    expect(messages(appVersionSchema, undefined)).toEqual([APP_VERSION_MESSAGE]);
  });

  it('accepts core numbers up to Number.MAX_SAFE_INTEGER', () => {
    for (const version of [
      '9007199254740991.0.0',
      '0.9007199254740991.0',
      '0.0.9007199254740991',
      '1.2.0-99999999999999999999',
    ]) {
      expect(appVersionSchema.parse(version)).toBe(version);
    }
  });

  it.each(['9007199254740992.0.0', '1.9007199254740992.0', '1.2.99999999999999999999-beta'])(
    'rejects %s (core number above Number.MAX_SAFE_INTEGER) with one message',
    (version) => {
      expect(messages(appVersionSchema, version)).toEqual([APP_VERSION_MESSAGE]);
    },
  );

  it(`rejects a valid semver longer than ${APP_VERSION_MAX_LENGTH} characters with one message`, () => {
    const long = `1.2.0-${'a'.repeat(APP_VERSION_MAX_LENGTH)}`;
    expect(messages(appVersionSchema, long)).toEqual([APP_VERSION_TOO_LONG_MESSAGE]);
    const max = `1.2.0-${'a'.repeat(APP_VERSION_MAX_LENGTH - 6)}`;
    expect(max).toHaveLength(APP_VERSION_MAX_LENGTH);
    expect(appVersionSchema.parse(max)).toBe(max);
  });
});

describe('licenseCheckSchema', () => {
  it('accepts the base64url of 16 random bytes (22 characters)', () => {
    for (let i = 0; i < 50; i++) {
      const nonce = randomBytes(16).toString('base64url');
      expect(nonce).toHaveLength(22);
      expect(licenseCheckSchema.parse({ nonce })).toEqual({ nonce });
    }
  });

  it('accepts every last character a 16-byte value can end with', () => {
    for (const last of 'AQgw') {
      expect(CLIENT_NONCE_PATTERN.test(`${'a'.repeat(21)}${last}`)).toBe(true);
    }
  });

  it('drops unknown keys', () => {
    const nonce = 'abcdefghijklmnopqrstuA';
    expect(licenseCheckSchema.parse({ nonce, extra: 1 })).toEqual({ nonce });
  });

  it.each([
    ['21 characters', 'abcdefghijklmnopqrstA'],
    ['23 characters', 'abcdefghijklmnopqrstuvA'],
    ['padding', 'abcdefghijklmnopqrstA='],
    ['a last character outside [AQgw]', 'abcdefghijklmnopqrstuB'],
    ['a standard base64 character', 'abcdefghijklmnopqrst+A'],
    ['an empty string', ''],
    ['a number', 1234],
  ])('rejects %s on field nonce', (_label, nonce) => {
    const result = licenseCheckSchema.safeParse({ nonce });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
      ['nonce', CLIENT_NONCE_MESSAGE],
    ]);
  });

  it('rejects a missing nonce on field nonce', () => {
    const result = licenseCheckSchema.safeParse({});
    expect(result.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
      ['nonce', CLIENT_NONCE_MESSAGE],
    ]);
  });
});
