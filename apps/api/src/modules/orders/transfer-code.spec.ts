import {
  TRANSFER_CODE_ALPHABET,
  TRANSFER_CODE_LENGTH,
  TransferCodeGenerator,
} from './transfer-code';

describe('TransferCodeGenerator', () => {
  it('uses the 31 unambiguous characters and 6 of them per code', () => {
    expect(TRANSFER_CODE_ALPHABET).toBe('ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    expect(TRANSFER_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(TRANSFER_CODE_ALPHABET).size).toBe(31);
    expect(TRANSFER_CODE_LENGTH).toBe(6);
  });

  it('never gives 0, O, 1, I or L in 10,000 codes, and uses every character of the alphabet', () => {
    const generator = new TransferCodeGenerator();
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const code = generator.suffix();
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      expect(code).not.toMatch(/[0O1IL]/);
      for (const char of code) {
        seen.add(char);
      }
    }
    expect([...seen].sort().join('')).toBe([...TRANSFER_CODE_ALPHABET].sort().join(''));
  });
});
