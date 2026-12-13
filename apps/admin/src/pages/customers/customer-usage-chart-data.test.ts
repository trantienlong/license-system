import type { CustomerUsage } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { customerUsageChartData } from './customer-usage-chart-data';

describe('customerUsageChartData', () => {
  it('labels each day DD/MM with its minutes', () => {
    const usage: CustomerUsage = {
      days: 30,
      from: '2026-12-31',
      to: '2027-01-01',
      points: [
        { date: '2026-12-31', minutes: 120, sessions: 2 },
        { date: '2027-01-01', minutes: 0, sessions: 0 },
      ],
      minutes: 120,
      sessions: 2,
    };
    expect(customerUsageChartData(usage)).toEqual([
      { label: '31/12', minutes: 120 },
      { label: '01/01', minutes: 0 },
    ]);
  });
});
