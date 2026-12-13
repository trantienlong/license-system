import { describe, expect, it } from 'vitest';
import { CHART_COLORS, chartColor } from './chart-colors';

describe('chartColor', () => {
  it('cycles through the shared palette', () => {
    expect(CHART_COLORS).toHaveLength(8);
    expect(chartColor(0)).toBe('#1677ff');
    expect(chartColor(8)).toBe(chartColor(0));
    expect(chartColor(9)).toBe('#52c41a');
  });
});
