import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANKS, findBank } from './banks';

describe('BANKS', () => {
  it('has the entries of banks.json, with exactly bin, shortName and name', () => {
    const raw = JSON.parse(readFileSync(join(__dirname, 'banks.json'), 'utf8')) as unknown[];
    expect(BANKS).toEqual(raw);
    expect(BANKS.length).toBeGreaterThan(50);
    for (const bank of BANKS) {
      expect(Object.keys(bank)).toEqual(['bin', 'shortName', 'name']);
    }
  });

  it('gives every bank a 6-digit BIN and non-blank NFC names without extra spaces', () => {
    for (const bank of BANKS) {
      expect(bank.bin).toMatch(/^\d{6}$/);
      for (const name of [bank.shortName, bank.name]) {
        expect(name.trim()).not.toBe('');
        expect(name).toBe(name.trim());
        expect(name).not.toMatch(/\s{2}/);
        // Dựng sẵn (NFC), để ô tìm kiếm gõ tiếng Việt khớp được.
        expect(name).toBe(name.normalize('NFC'));
      }
    }
  });

  it('has no duplicate BIN', () => {
    expect(new Set(BANKS.map((bank) => bank.bin)).size).toBe(BANKS.length);
  });

  it('has Vietcombank as 970436', () => {
    expect(findBank('970436')).toEqual({
      bin: '970436',
      shortName: 'Vietcombank',
      name: 'Ngân hàng TMCP Ngoại Thương Việt Nam',
    });
  });

  it('returns undefined for an unknown BIN', () => {
    expect(findBank('999999')).toBeUndefined();
    expect(findBank('')).toBeUndefined();
  });

  it('is read-only', () => {
    expect(Object.isFrozen(BANKS)).toBe(true);
    expect(Object.isFrozen(BANKS[0])).toBe(true);
  });
});
