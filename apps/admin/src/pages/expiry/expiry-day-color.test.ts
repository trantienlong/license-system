import { describe, expect, it } from 'vitest';
import { expiryDayColor } from './expiry-day-color';

const TODAY = '2026-12-10';

describe('expiryDayColor', () => {
  it('colors past days red, then by the days left: warnDays orange, 7 gold, more green', () => {
    expect(expiryDayColor('2026-12-09', TODAY, 2)).toBe('red');
    expect(expiryDayColor('2026-11-30', TODAY, 2)).toBe('red');
    expect(expiryDayColor('2026-12-10', TODAY, 2)).toBe('orange');
    expect(expiryDayColor('2026-12-12', TODAY, 2)).toBe('orange');
    expect(expiryDayColor('2026-12-13', TODAY, 2)).toBe('gold');
    expect(expiryDayColor('2026-12-17', TODAY, 2)).toBe('gold');
    expect(expiryDayColor('2026-12-18', TODAY, 2)).toBe('green');
    expect(expiryDayColor('2027-01-15', TODAY, 2)).toBe('green');
  });

  it('follows warnDays', () => {
    expect(expiryDayColor('2026-12-15', TODAY, 5)).toBe('orange');
    expect(expiryDayColor('2026-12-16', TODAY, 5)).toBe('gold');
    expect(expiryDayColor('2026-12-10', TODAY, 0)).toBe('orange');
    expect(expiryDayColor('2026-12-11', TODAY, 0)).toBe('gold');
    // warnDays lớn hơn 7: còn ≤ warnDays ngày vẫn là cam.
    expect(expiryDayColor('2026-12-20', TODAY, 10)).toBe('orange');
  });

  it('counts calendar days across months, years and leap days', () => {
    expect(expiryDayColor('2027-01-02', '2026-12-31', 2)).toBe('orange');
    // 2028 là năm nhuận: 28/02 → 01/03 là 2 ngày (qua 29/02), → 02/03 là 3 ngày.
    expect(expiryDayColor('2028-03-01', '2028-02-28', 2)).toBe('orange');
    expect(expiryDayColor('2028-03-02', '2028-02-28', 2)).toBe('gold');
    expect(expiryDayColor('2027-03-02', '2027-02-28', 2)).toBe('orange');
    expect(expiryDayColor('2026-12-31', '2027-01-01', 2)).toBe('red');
  });
});
