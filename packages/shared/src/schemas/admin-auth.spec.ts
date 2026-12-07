import { describe, expect, it } from 'vitest';
import { adminLoginSchema } from '../index';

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
