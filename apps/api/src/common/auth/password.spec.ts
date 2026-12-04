import {
  TEMP_PASSWORD_ALPHABET,
  TEMP_PASSWORD_LENGTH,
  generateTempPassword,
  hashPassword,
  verifyPassword,
} from './password';

describe('password', () => {
  it('hashes with Argon2id m=19456, t=2, p=1', async () => {
    const hashed = await hashPassword('mat-khau-dung');
    expect(hashed.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('giong-nhau')).not.toBe(await hashPassword('giong-nhau'));
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hashed = await hashPassword('mat-khau-dung');
    await expect(verifyPassword(hashed, 'mat-khau-dung')).resolves.toBe(true);
    await expect(verifyPassword(hashed, 'mat-khau-sai')).resolves.toBe(false);
  });

  it('returns false for a malformed hash instead of throwing', async () => {
    await expect(verifyPassword('khong-phai-hash', 'bat-ky')).resolves.toBe(false);
  });

  it('generates a 12-character temp password from the unambiguous alphabet', () => {
    expect(TEMP_PASSWORD_LENGTH).toBe(12);
    for (let i = 0; i < 50; i += 1) {
      const temp = generateTempPassword();
      expect(temp).toHaveLength(12);
      for (const ch of temp) {
        expect(TEMP_PASSWORD_ALPHABET).toContain(ch);
      }
    }
    expect(TEMP_PASSWORD_ALPHABET).not.toMatch(/[IOlo01]/);
  });

  it('generates a different temp password on each call', () => {
    expect(generateTempPassword()).not.toBe(generateTempPassword());
  });
});
