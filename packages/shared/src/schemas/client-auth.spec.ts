import { describe, expect, it } from 'vitest';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  APP_VERSION_MESSAGE,
  CLIENT_DEVICE_NAME_MAX_LENGTH,
  CLIENT_NONCE_MESSAGE,
  CLIENT_OS_MAX_LENGTH,
  CURRENT_PASSWORD_REQUIRED_MESSAGE,
  FINGERPRINT_MESSAGE,
  clientChangePasswordSchema,
  clientLoginSchema,
} from '../index';

const FINGERPRINT = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

const VALID = {
  username: 'khach1',
  password: 'matkhau123',
  fingerprint: FINGERPRINT,
  deviceName: 'Máy văn phòng',
  os: 'macOS 15.1',
  appVersion: '1.2.0',
  nonce: 'AAECAwQFBgcICQoLDA0ODw',
};

/** Các lỗi `[trường, thông điệp]` của body. */
function issues(input: unknown): [string, string][] {
  const result = clientLoginSchema.safeParse(input);
  return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
}

describe('clientLoginSchema', () => {
  it('accepts a valid body unchanged', () => {
    expect(clientLoginSchema.parse(VALID)).toEqual(VALID);
  });

  it('trims and lowercases the username, keeps the password as is', () => {
    expect(
      clientLoginSchema.parse({ ...VALID, username: '  KhAch.ABC ', password: ' Mật Khẩu ' }),
    ).toMatchObject({ username: 'khach.abc', password: ' Mật Khẩu ' });
  });

  it('does not check the username pattern (an unknown username is INVALID_CREDENTIALS)', () => {
    expect(clientLoginSchema.parse({ ...VALID, username: 'Tên Có Dấu' }).username).toBe(
      'tên có dấu',
    );
  });

  it('trims the device name and the OS, and accepts an empty OS', () => {
    expect(
      clientLoginSchema.parse({ ...VALID, deviceName: '  Laptop  ', os: '   ' }),
    ).toMatchObject({ deviceName: 'Laptop', os: '' });
  });

  it('drops unknown keys', () => {
    expect(clientLoginSchema.parse({ ...VALID, customerId: 'x' })).toEqual(VALID);
  });

  it.each([
    ['username', 'Nhập tên đăng nhập.'],
    ['password', 'Nhập mật khẩu.'],
    ['fingerprint', FINGERPRINT_MESSAGE],
    ['deviceName', 'Nhập tên máy.'],
    ['os', 'Hệ điều hành phải là chuỗi ký tự.'],
    ['appVersion', APP_VERSION_MESSAGE],
    ['nonce', CLIENT_NONCE_MESSAGE],
  ])('rejects a missing %s on that field', (field, message) => {
    const input: Record<string, unknown> = { ...VALID };
    delete input[field];
    expect(issues(input)).toEqual([[field, message]]);
  });

  it.each<[string, Record<string, unknown>, string, string]>([
    ['a blank username', { username: '   ' }, 'username', 'Nhập tên đăng nhập.'],
    [
      'a username over 100 characters',
      { username: 'a'.repeat(101) },
      'username',
      'Tên đăng nhập tối đa 100 ký tự.',
    ],
    ['an empty password', { password: '' }, 'password', 'Nhập mật khẩu.'],
    [
      'a password over the maximum',
      { password: 'p'.repeat(ADMIN_PASSWORD_MAX_LENGTH + 1) },
      'password',
      `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
    ],
    [
      'an uppercase fingerprint',
      { fingerprint: FINGERPRINT.toUpperCase() },
      'fingerprint',
      FINGERPRINT_MESSAGE,
    ],
    [
      'a 63-character fingerprint',
      { fingerprint: FINGERPRINT.slice(1) },
      'fingerprint',
      FINGERPRINT_MESSAGE,
    ],
    [
      'a fingerprint with a non-hex character',
      { fingerprint: `${FINGERPRINT.slice(1)}z` },
      'fingerprint',
      FINGERPRINT_MESSAGE,
    ],
    ['an empty device name', { deviceName: '' }, 'deviceName', 'Nhập tên máy.'],
    ['a blank device name', { deviceName: '   ' }, 'deviceName', 'Nhập tên máy.'],
    [
      `a device name of ${CLIENT_DEVICE_NAME_MAX_LENGTH + 1} characters`,
      { deviceName: 'm'.repeat(CLIENT_DEVICE_NAME_MAX_LENGTH + 1) },
      'deviceName',
      'Tên máy tối đa 100 ký tự.',
    ],
    [
      `an OS of ${CLIENT_OS_MAX_LENGTH + 1} characters`,
      { os: 'o'.repeat(CLIENT_OS_MAX_LENGTH + 1) },
      'os',
      'Hệ điều hành tối đa 100 ký tự.',
    ],
    ['a non-semver app version', { appVersion: '1.2' }, 'appVersion', APP_VERSION_MESSAGE],
    ['a v-prefixed app version', { appVersion: 'v1.2.0' }, 'appVersion', APP_VERSION_MESSAGE],
    ['a 21-character nonce', { nonce: 'abcdefghijklmnopqrstA' }, 'nonce', CLIENT_NONCE_MESSAGE],
    ['a padded nonce', { nonce: 'abcdefghijklmnopqrstA=' }, 'nonce', CLIENT_NONCE_MESSAGE],
  ])('rejects %s', (_label, override, field, message) => {
    expect(issues({ ...VALID, ...override })).toEqual([[field, message]]);
  });

  it('accepts the maximum lengths', () => {
    const input = {
      ...VALID,
      username: 'a'.repeat(100),
      password: 'p'.repeat(ADMIN_PASSWORD_MAX_LENGTH),
      deviceName: 'm'.repeat(CLIENT_DEVICE_NAME_MAX_LENGTH),
      os: 'o'.repeat(CLIENT_OS_MAX_LENGTH),
    };
    expect(clientLoginSchema.parse(input)).toEqual(input);
  });
});

describe('clientChangePasswordSchema (Story 3.6)', () => {
  const NEW_PASSWORD = 'matkhaumoi1';

  /** Các lỗi `[trường, thông điệp]` của body. */
  function changeIssues(input: unknown): [string, string][] {
    const result = clientChangePasswordSchema.safeParse(input);
    return (result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]);
  }

  it('accepts only newPassword (forced change)', () => {
    expect(clientChangePasswordSchema.parse({ newPassword: NEW_PASSWORD })).toEqual({
      newPassword: NEW_PASSWORD,
    });
  });

  it('accepts both passwords and keeps them as sent (no trim)', () => {
    const input = { currentPassword: ' cu ', newPassword: ' Mật khẩu mới ' };
    expect(clientChangePasswordSchema.parse(input)).toEqual(input);
  });

  it('accepts an empty currentPassword (the service decides whether it is required)', () => {
    expect(
      clientChangePasswordSchema.parse({ currentPassword: '', newPassword: NEW_PASSWORD }),
    ).toEqual({ currentPassword: '', newPassword: NEW_PASSWORD });
  });

  it('drops unknown keys', () => {
    expect(
      clientChangePasswordSchema.parse({ newPassword: NEW_PASSWORD, customerId: 'x' }),
    ).toEqual({ newPassword: NEW_PASSWORD });
  });

  it('accepts the maximum lengths', () => {
    const input = {
      currentPassword: 'c'.repeat(ADMIN_PASSWORD_MAX_LENGTH),
      newPassword: 'n'.repeat(ADMIN_PASSWORD_MAX_LENGTH),
    };
    expect(clientChangePasswordSchema.parse(input)).toEqual(input);
  });

  it.each<[string, Record<string, unknown>, string, string]>([
    [
      'a null currentPassword',
      { currentPassword: null, newPassword: NEW_PASSWORD },
      'currentPassword',
      CURRENT_PASSWORD_REQUIRED_MESSAGE,
    ],
    [
      'a numeric currentPassword',
      { currentPassword: 12345678, newPassword: NEW_PASSWORD },
      'currentPassword',
      CURRENT_PASSWORD_REQUIRED_MESSAGE,
    ],
    [
      `a currentPassword of ${ADMIN_PASSWORD_MAX_LENGTH + 1} characters`,
      { currentPassword: 'c'.repeat(ADMIN_PASSWORD_MAX_LENGTH + 1), newPassword: NEW_PASSWORD },
      'currentPassword',
      `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
    ],
    ['a missing newPassword', { currentPassword: 'cu' }, 'newPassword', 'Nhập mật khẩu.'],
    ['an empty newPassword', { newPassword: '' }, 'newPassword', 'Nhập mật khẩu.'],
    [
      'a newPassword of 7 characters',
      { newPassword: 'n'.repeat(7) },
      'newPassword',
      'Mật khẩu phải có ít nhất 8 ký tự.',
    ],
    [
      `a newPassword of ${ADMIN_PASSWORD_MAX_LENGTH + 1} characters`,
      { newPassword: 'n'.repeat(ADMIN_PASSWORD_MAX_LENGTH + 1) },
      'newPassword',
      `Mật khẩu tối đa ${ADMIN_PASSWORD_MAX_LENGTH} ký tự.`,
    ],
  ])('rejects %s on that field', (_label, input, field, message) => {
    expect(changeIssues(input)).toEqual([[field, message]]);
  });

  it('counts spaces: 7 characters padded with spaces is 9 characters', () => {
    expect(clientChangePasswordSchema.parse({ newPassword: ' abcdefg ' }).newPassword).toBe(
      ' abcdefg ',
    );
    expect(changeIssues({ newPassword: '       ' })).toEqual([
      ['newPassword', 'Mật khẩu phải có ít nhất 8 ký tự.'],
    ]);
  });
});
