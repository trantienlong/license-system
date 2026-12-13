import type { UsageStats } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { CHART_COLORS } from '../../utils/chart-colors';
import {
  USAGE_HOURS_GROUP_BY_OPTIONS,
  USAGE_UNKNOWN_COLOR,
  dauChartData,
  formatSessionMinutes,
  hoursChartData,
  shareChartData,
} from './usage-chart-data';

const STATS: UsageStats = {
  from: '2026-11-30',
  to: '2026-12-02',
  total: { minutes: 255, sessions: 5, avgSessionMinutes: 51 },
  days: [
    { period: '2026-11-30', activeCustomers: 1, minutes: 45, sessions: 1 },
    { period: '2026-12-01', activeCustomers: 0, minutes: 0, sessions: 0 },
    { period: '2026-12-02', activeCustomers: 2, minutes: 210, sessions: 4 },
  ],
  months: [
    { period: '2026-11', minutes: 45, sessions: 1 },
    { period: '2026-12', minutes: 210, sessions: 4 },
  ],
  topCustomers: [],
  appVersions: [],
  osList: [],
};

describe('dauChartData', () => {
  it('has one point per day with the number of active customers', () => {
    expect(dauChartData(STATS)).toEqual([
      { label: '30/11/2026', activeCustomers: 1 },
      { label: '01/12/2026', activeCustomers: 0 },
      { label: '02/12/2026', activeCustomers: 2 },
    ]);
  });
});

describe('hoursChartData', () => {
  it('turns minutes into hours per day or per month', () => {
    expect(hoursChartData(STATS, 'day')).toEqual([
      { label: '30/11/2026', hours: 0.8 },
      { label: '01/12/2026', hours: 0 },
      { label: '02/12/2026', hours: 3.5 },
    ]);
    expect(hoursChartData(STATS, 'month')).toEqual([
      { label: '11/2026', hours: 0.8 },
      { label: '12/2026', hours: 3.5 },
    ]);
  });

  it('offers Ngày and Tháng', () => {
    expect(USAGE_HOURS_GROUP_BY_OPTIONS).toEqual([
      { value: 'day', label: 'Ngày' },
      { value: 'month', label: 'Tháng' },
    ]);
  });
});

describe('shareChartData', () => {
  it('keeps the API order, names null "Không rõ" in grey', () => {
    expect(
      shareChartData([
        { value: '1.2.0', sessions: 3 },
        { value: '1.1.0', sessions: 1 },
        { value: null, sessions: 1 },
      ]),
    ).toEqual([
      { name: '1.2.0', sessions: 3, fill: CHART_COLORS[0] },
      { name: '1.1.0', sessions: 1, fill: CHART_COLORS[1] },
      { name: 'Không rõ', sessions: 1, fill: USAGE_UNKNOWN_COLOR },
    ]);
    expect(shareChartData([])).toEqual([]);
  });
});

describe('usage texts', () => {
  it('shows the average per session in minutes, or a dash without sessions', () => {
    expect(formatSessionMinutes(52.5)).toBe('52,5 phút');
    expect(formatSessionMinutes(42.9)).toBe('42,9 phút');
    expect(formatSessionMinutes(60)).toBe('60 phút');
    expect(formatSessionMinutes(null)).toBe('—');
  });
});
