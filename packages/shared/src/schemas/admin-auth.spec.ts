import { describe, expect, it } from 'vitest';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_PASSWORD_MIN_LENGTH,
  adminChangePasswordSchema,
  adminLoginSchema,
} from '../index';

describe('adminLoginSchema', () => {
  it('trims and lowercases the username, keeping the password as is', () => {
    expect(adminLoginSchema.parse({ username: '  AdMin ', password: ' Mật Khẩu ' })).toEqual({
      username: 'admin',
      password: ' Mật Khẩu ',
    });
  });

  it('strips unknown keys', () => {
    expect(adminLoginSchema.parse({ username: 'an', password: 'x', role: 'ADMIN' })).toEqual({
      username: 'an',
      password: 'x',
    });
  });

  it.each([
    ['missing username', { password: 'x' }, 'username'],
    ['blank username', { username: '   ', password: 'x' }, 'username'],
    ['username over 100 characters', { username: 'a'.repeat(101), password: 'x' }, 'username'],
    ['missing password', { username: 'an' }, 'password'],
    ['empty password', { username: 'an', password: '' }, 'password'],
    ['password over 256 characters', { username: 'an', password: 'p'.repeat(257) }, 'password'],
    ['non-string password', { username: 'an', password: 123 }, 'password'],
  ])('rejects %s', (_name, input, field) => {
    const result = adminLoginSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([field]);
  });

  it('accepts the boundary lengths after trimming', () => {
    const username = ` ${'A'.repeat(100)} `;
    expect(adminLoginSchema.parse({ username, password: 'p'.repeat(256) })).toEqual({
      username: 'a'.repeat(100),
      password: 'p'.repeat(256),
    });
    expect(adminLoginSchema.safeParse({ username: 'a', password: 'p' }).success).toBe(true);
  });
});

describe('adminChangePasswordSchema', () => {
  const issuesOf = (input: unknown) =>
    adminChangePasswordSchema
      .safeParse(input)
      .error?.issues.map((issue) => [issue.path.join('.'), issue.message]);

  it('keeps both passwords as is (no trim) and strips unknown keys', () => {
    expect(
      adminChangePasswordSchema.parse({
        currentPassword: ' cũ ',
        newPassword: ' Mật khẩu mới ',
        confirmPassword: 'x',
      }),
    ).toEqual({ currentPassword: ' cũ ', newPassword: ' Mật khẩu mới ' });
  });

  it('requires at least 8 characters for the new password', () => {
    expect(ADMIN_PASSWORD_MIN_LENGTH).toBe(8);
    expect(issuesOf({ currentPassword: 'cu', newPassword: '1234567' })).toEqual([
      ['newPassword', 'Mật khẩu mới phải có ít nhất 8 ký tự.'],
    ]);
    expect(
      adminChangePasswordSchema.safeParse({ currentPassword: 'cu', newPassword: '12345678' })
        .success,
    ).toBe(true);
  });

  it('rejects a new password equal to the current one on the newPassword field', () => {
    expect(issuesOf({ currentPassword: 'mat-khau-1', newPassword: 'mat-khau-1' })).toEqual([
      ['newPassword', 'Mật khẩu mới phải khác mật khẩu hiện tại.'],
    ]);
  });

  it('treats passwords that differ only by spaces or case as different', () => {
    for (const newPassword of ['mat-khau-1 ', 'Mat-khau-1']) {
      expect(
        adminChangePasswordSchema.safeParse({ currentPassword: 'mat-khau-1', newPassword }).success,
      ).toBe(true);
    }
  });

  it.each([
    ['missing currentPassword', { newPassword: 'mat-khau-moi' }, 'currentPassword'],
    [
      'empty currentPassword',
      { currentPassword: '', newPassword: 'mat-khau-moi' },
      'currentPassword',
    ],
    [
      'currentPassword over 256 characters',
      { currentPassword: 'p'.repeat(257), newPassword: 'mat-khau-moi' },
      'currentPassword',
    ],
    ['missing newPassword', { currentPassword: 'cu' }, 'newPassword'],
    [
      'newPassword over 256 characters',
      { currentPassword: 'cu', newPassword: 'p'.repeat(257) },
      'newPassword',
    ],
    ['non-string newPassword', { currentPassword: 'cu', newPassword: 12345678 }, 'newPassword'],
  ])('rejects %s', (_name, input, field) => {
    const result = adminChangePasswordSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([field]);
  });

  it('accepts the boundary lengths', () => {
    expect(
      adminChangePasswordSchema.safeParse({
        currentPassword: 'p'.repeat(ADMIN_PASSWORD_MAX_LENGTH),
        newPassword: 'n'.repeat(ADMIN_PASSWORD_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      adminChangePasswordSchema.safeParse({ currentPassword: 'p', newPassword: 'n'.repeat(8) })
        .success,
    ).toBe(true);
  });
});
