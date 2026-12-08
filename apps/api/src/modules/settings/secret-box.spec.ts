import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret } from './secret-box';

const KEY = randomBytes(32);

function parts(stored: string): Buffer[] {
  return stored.split(':').map((part) => Buffer.from(part, 'base64'));
}

/** Đổi một byte của phần thứ `index` rồi ghép lại. */
function tamper(stored: string, index: number): string {
  const all = parts(stored);
  const target = all[index]!;
  target[0] = target[0]! ^ 0x01;
  return all.map((part) => part.toString('base64')).join(':');
}

describe('encryptSecret / decryptSecret', () => {
  it.each(['Smtp-Secret-1', 'mật khẩu có dấu ✓', 'x', 'p'.repeat(256), ''])(
    'round-trips %p',
    (plain) => {
      expect(decryptSecret(encryptSecret(plain, KEY), KEY)).toBe(plain);
    },
  );

  it('stores iv:tag:ciphertext in base64 with a 12-byte IV and a 16-byte tag', () => {
    const stored = encryptSecret('Smtp-Secret-1', KEY);

    expect(stored).toMatch(/^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    const [iv, tag, ciphertext] = parts(stored);
    expect(iv).toHaveLength(12);
    expect(tag).toHaveLength(16);
    expect(ciphertext).toHaveLength(Buffer.byteLength('Smtp-Secret-1'));
    expect(stored).not.toContain('Smtp-Secret-1');
  });

  it('uses a fresh IV each time, so the same secret gives different strings', () => {
    const first = encryptSecret('Smtp-Secret-1', KEY);
    const second = encryptSecret('Smtp-Secret-1', KEY);

    expect(first).not.toBe(second);
    expect(parts(first)[0]).not.toEqual(parts(second)[0]);
    expect(decryptSecret(second, KEY)).toBe('Smtp-Secret-1');
  });

  it.each([
    ['the IV', 0],
    ['the tag', 1],
    ['the ciphertext', 2],
  ])('throws when %s is tampered with', (_name, index) => {
    const stored = encryptSecret('Smtp-Secret-1', KEY);
    expect(() => decryptSecret(tamper(stored, index), KEY)).toThrow();
  });

  it('throws with another key', () => {
    const stored = encryptSecret('Smtp-Secret-1', KEY);
    expect(() => decryptSecret(stored, randomBytes(32))).toThrow();
  });

  it.each([
    ['plain text', 'Smtp-Secret-1'],
    ['two parts', 'AAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAA=='],
    ['four parts', 'a:b:c:d'],
    ['an empty string', ''],
    ['non-base64 characters', '!!!!:AAAAAAAAAAAAAAAAAAAAAA==:AAAA'],
    [
      'a short IV',
      `${Buffer.alloc(8).toString('base64')}:${Buffer.alloc(16).toString('base64')}:AAAA`,
    ],
    [
      'a short tag',
      `${Buffer.alloc(12).toString('base64')}:${Buffer.alloc(8).toString('base64')}:AAAA`,
    ],
  ])('throws for %s', (_name, stored) => {
    expect(() => decryptSecret(stored, KEY)).toThrow();
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => encryptSecret('x', randomBytes(16))).toThrow('32 byte');
    expect(() => decryptSecret(encryptSecret('x', KEY), randomBytes(31))).toThrow('32 byte');
  });
});
