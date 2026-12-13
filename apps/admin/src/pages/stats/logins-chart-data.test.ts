import { describe, expect, it } from 'vitest';
import {
  LOGIN_CHART_SERIES,
  LOGIN_FAILED_COLOR,
  LOGIN_SUCCESS_COLOR,
  loginChartData,
} from './logins-chart-data';

describe('loginChartData', () => {
  it('has one column per day, DD/MM/YYYY, with the successes and failures', () => {
    expect(
      loginChartData({
        days: [
          { period: '2026-12-31', success: 1, failed: 0 },
          { period: '2027-01-01', success: 0, failed: 0 },
          { period: '2027-01-02', success: 3, failed: 2 },
        ],
      }),
    ).toEqual([
      { label: '31/12/2026', success: 1, failed: 0 },
      { label: '01/01/2027', success: 0, failed: 0 },
      { label: '02/01/2027', success: 3, failed: 2 },
    ]);
    expect(loginChartData({ days: [] })).toEqual([]);
  });
});

describe('LOGIN_CHART_SERIES', () => {
  it('stacks Thành công in green under Thất bại in red', () => {
    expect(LOGIN_CHART_SERIES).toEqual([
      { dataKey: 'success', name: 'Thành công', stackId: 'logins', fill: '#52c41a' },
      { dataKey: 'failed', name: 'Thất bại', stackId: 'logins', fill: '#ff4d4f' },
    ]);
    expect([LOGIN_SUCCESS_COLOR, LOGIN_FAILED_COLOR]).toEqual(['#52c41a', '#ff4d4f']);
  });
});
