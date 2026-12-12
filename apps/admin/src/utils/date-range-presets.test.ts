import { describe, expect, it } from 'vitest';
import {
  DATE_RANGE_PRESETS,
  DATE_RANGE_PRESET_LABELS,
  defaultDateRange,
  presetRange,
} from './date-range-presets';

/** 2026-12-09T17:30:00Z = 00:30 ngày 10/12/2026 giờ VN (máy test chạy ở UTC, vẫn ngày 09/12). */
const NOW = new Date('2026-12-09T17:30:00Z');

describe('presetRange', () => {
  it('computes every preset from the VN day of now (TCCN 5)', () => {
    expect(presetRange('today', NOW)).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(presetRange('last7Days', NOW)).toEqual({ from: '2026-12-04', to: '2026-12-10' });
    expect(presetRange('thisMonth', NOW)).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(presetRange('lastMonth', NOW)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('thisYear', NOW)).toEqual({ from: '2026-01-01', to: '2026-12-10' });
  });

  it('goes back across a month, a year and a leap February', () => {
    const newYear = new Date('2027-01-02T03:00:00Z');
    expect(presetRange('last7Days', newYear)).toEqual({ from: '2026-12-27', to: '2027-01-02' });
    expect(presetRange('lastMonth', newYear)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('thisYear', newYear)).toEqual({ from: '2027-01-01', to: '2027-01-02' });
    const march = new Date('2028-03-31T03:00:00Z');
    expect(presetRange('lastMonth', march)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(presetRange('thisMonth', march)).toEqual({ from: '2028-03-01', to: '2028-03-31' });
  });

  it('switches day at 00:00 VN, not at 00:00 UTC', () => {
    expect(presetRange('today', new Date('2026-12-31T16:59:59Z'))).toEqual({
      from: '2026-12-31',
      to: '2026-12-31',
    });
    expect(presetRange('today', new Date('2026-12-31T17:00:00Z'))).toEqual({
      from: '2027-01-01',
      to: '2027-01-01',
    });
  });
});

describe('defaultDateRange', () => {
  it('is this month up to today', () => {
    expect(defaultDateRange(NOW)).toEqual({
      preset: 'thisMonth',
      from: '2026-12-01',
      to: '2026-12-10',
    });
  });
});

describe('DATE_RANGE_PRESET_LABELS', () => {
  it('names the six presets of FR-107 in order', () => {
    expect(DATE_RANGE_PRESETS.map((preset) => DATE_RANGE_PRESET_LABELS[preset])).toEqual([
      'Hôm nay',
      '7 ngày',
      'Tháng này',
      'Tháng trước',
      'Năm nay',
      'Tùy chọn',
    ]);
  });
});
