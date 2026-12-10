import { describe, expect, it } from 'vitest';
import { DurationUnit, EXPIRY_TEST_VECTORS } from './index';

/** Chuỗi ISO UTC chuẩn: `new Date(s).toISOString()` cho lại đúng chuỗi đó. */
function isCanonicalUtc(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

describe('EXPIRY_TEST_VECTORS', () => {
  it('is not empty and has unique names', () => {
    const names = EXPIRY_TEST_VECTORS.map((v) => v.name);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(EXPIRY_TEST_VECTORS)('$name: expects 23:59:59 VN (16:59:59.000Z)', (v) => {
    expect(v.expected).toMatch(/T16:59:59\.000Z$/);
  });

  it.each(EXPIRY_TEST_VECTORS)('$name: uses canonical ISO UTC timestamps', (v) => {
    for (const value of [v.current, v.now, v.expected]) {
      if (value !== null) expect(isCanonicalUtc(value)).toBe(true);
    }
  });

  it.each(EXPIRY_TEST_VECTORS)('$name: adds a positive whole number of a known unit', (v) => {
    expect(Number.isSafeInteger(v.value) && v.value > 0).toBe(true);
    expect(Object.values(DurationUnit)).toContain(v.unit);
  });

  it('covers every unit, a missing expiry and the three PRD FR-46 examples', () => {
    expect(new Set(EXPIRY_TEST_VECTORS.map((v) => v.unit))).toEqual(
      new Set(Object.values(DurationUnit)),
    );
    expect(EXPIRY_TEST_VECTORS.some((v) => v.current === null)).toBe(true);
    // Ba ví dụ của PRD FR-46; ví dụ thứ ba là chuỗi 31/01 -> 28/02 -> 28/03 nên có hai bước.
    const prd = EXPIRY_TEST_VECTORS.filter((v) => v.name.startsWith('PRD FR-46:'));
    expect(prd.map((v) => `${v.current} +${v.value} ${v.unit} @ ${v.now} = ${v.expected}`)).toEqual(
      [
        '2027-01-10T16:59:59.000Z +1 MONTH @ 2027-01-08T03:00:00.000Z = 2027-02-10T16:59:59.000Z',
        '2027-01-05T16:59:59.000Z +1 MONTH @ 2027-01-08T03:00:00.000Z = 2027-02-08T16:59:59.000Z',
        '2027-01-31T16:59:59.000Z +1 MONTH @ 2027-01-20T03:00:00.000Z = 2027-02-28T16:59:59.000Z',
        '2027-02-28T16:59:59.000Z +1 MONTH @ 2027-02-20T03:00:00.000Z = 2027-03-28T16:59:59.000Z',
      ],
    );
  });
});
