import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_PASSWORD_LENGTH,
  PASSWORD_ALPHABET,
  generatePassword,
} from './generate-password';

describe('generatePassword', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives 12 characters from the unambiguous alphabet', () => {
    expect(GENERATED_PASSWORD_LENGTH).toBe(12);
    expect(PASSWORD_ALPHABET).not.toMatch(/[IOlo01]/);
    for (let i = 0; i < 50; i += 1) {
      const password = generatePassword();
      expect(password).toHaveLength(12);
      expect([...password].every((char) => PASSWORD_ALPHABET.includes(char))).toBe(true);
    }
  });

  it('draws from crypto.getRandomValues and skips bytes that would bias the result', () => {
    // 56 ký tự: byte từ 224 trở lên bị bỏ. 0 → 'A', 1 → 'B', 57 → 'B', 55 → '9'.
    const fill = (array: Uint8Array) => {
      array.fill(0);
      array.set([255, 224, 0, 1, 57, 55]);
      return array;
    };
    const spy = vi
      .spyOn(crypto, 'getRandomValues')
      .mockImplementation(fill as unknown as typeof crypto.getRandomValues);

    expect(generatePassword()).toBe('AB' + 'B9' + 'A'.repeat(8));
    expect(spy).toHaveBeenCalled();
  });

  it('gives different passwords on each call', () => {
    expect(new Set(Array.from({ length: 20 }, () => generatePassword())).size).toBe(20);
  });
});
