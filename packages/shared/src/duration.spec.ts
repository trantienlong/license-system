import { describe, expect, it } from 'vitest';
import { DURATION_UNIT_LABELS, DurationUnit, formatDuration } from './index';

describe('DURATION_UNIT_LABELS', () => {
  it('has a lowercase Vietnamese label for every unit and nothing else', () => {
    expect(DURATION_UNIT_LABELS).toEqual({ DAY: 'ngày', MONTH: 'tháng', YEAR: 'năm' });
    expect(Object.keys(DURATION_UNIT_LABELS).sort()).toEqual(Object.values(DurationUnit).sort());
    expect(Object.isFrozen(DURATION_UNIT_LABELS)).toBe(true);
  });
});

describe('formatDuration', () => {
  it.each([
    [3, DurationUnit.MONTH, '3 tháng'],
    [1, DurationUnit.YEAR, '1 năm'],
    [30, DurationUnit.DAY, '30 ngày'],
    [3650, DurationUnit.DAY, '3650 ngày'],
  ])('formats %d %s', (value, unit, expected) => {
    expect(formatDuration(value, unit)).toBe(expected);
  });
});
