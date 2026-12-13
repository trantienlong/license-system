import type { RevenueStats } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { CHART_COLORS } from '../../utils/chart-colors';
import { REVENUE_STACK_ID, revenueChartData, revenueChartSeries } from './revenue-chart-data';

const PLAN_MONTH = '55555555-5555-4555-8555-555555555555';
const PLAN_YEAR = '66666666-6666-4666-8666-666666666666';
const ZERO = { orders: 0, newCustomers: 0, renewals: 0, listTotal: 0, discount: 0, revenue: 0 };

const STATS: RevenueStats = {
  from: '2026-12-01',
  to: '2027-02-28',
  groupBy: 'month',
  total: { ...ZERO, orders: 4, revenue: 3_100_000 },
  rows: [
    {
      period: '2026-12',
      ...ZERO,
      orders: 3,
      revenue: 2_800_000,
      byPlan: [
        { planId: PLAN_YEAR, revenue: 2_000_000 },
        { planId: PLAN_MONTH, revenue: 500_000 },
        { planId: null, revenue: 300_000 },
      ],
    },
    { period: '2027-01', ...ZERO, byPlan: [] },
    {
      period: '2027-02',
      ...ZERO,
      orders: 1,
      revenue: 300_000,
      byPlan: [{ planId: null, revenue: 300_000 }],
    },
  ],
  plans: [
    { planId: PLAN_YEAR, planName: '1 năm' },
    { planId: PLAN_MONTH, planName: '1 tháng' },
    { planId: null, planName: null },
  ],
};

describe('revenueChartSeries', () => {
  it('stacks one series per plan in the order of plans, "Tự nhập" for no plan', () => {
    const series = revenueChartSeries(STATS);

    expect(series.map(({ dataKey, name, stackId }) => ({ dataKey, name, stackId }))).toEqual([
      { dataKey: `plan:${PLAN_YEAR}`, name: '1 năm', stackId: REVENUE_STACK_ID },
      { dataKey: `plan:${PLAN_MONTH}`, name: '1 tháng', stackId: REVENUE_STACK_ID },
      { dataKey: 'plan:none', name: 'Tự nhập', stackId: REVENUE_STACK_ID },
    ]);
    // Mỗi gói một màu, theo thứ tự của bảng màu dùng chung (giữ nguyên màu của Story 6.3).
    expect(series.map((item) => item.fill)).toEqual(['#1677ff', '#52c41a', '#faad14']);
    expect(series.map((item) => item.fill)).toEqual(CHART_COLORS.slice(0, 3));
  });

  it('has no series without orders', () => {
    expect(revenueChartSeries({ ...STATS, plans: [] })).toEqual([]);
  });
});

describe('revenueChartData', () => {
  it('has one bar per period with the revenue of each plan sold in it', () => {
    const series = revenueChartSeries(STATS);
    const data = revenueChartData(STATS);

    expect(data).toEqual([
      {
        label: '12/2026',
        [`plan:${PLAN_YEAR}`]: 2_000_000,
        [`plan:${PLAN_MONTH}`]: 500_000,
        'plan:none': 300_000,
      },
      { label: '01/2027' },
      { label: '02/2027', 'plan:none': 300_000 },
    ]);
    // Mọi khóa dữ liệu (trừ nhãn) đều là một series, và tổng của cột bằng thực thu của kỳ.
    const keys = new Set(series.map((item) => item.dataKey));
    data.forEach((point, index) => {
      const amounts = Object.entries(point).filter(([key]) => key !== 'label');
      expect(amounts.every(([key]) => keys.has(key))).toBe(true);
      expect(amounts.reduce((sum, [, value]) => sum + Number(value), 0)).toBe(
        STATS.rows[index]!.revenue,
      );
    });
  });

  it('labels days and years', () => {
    expect(
      revenueChartData({
        ...STATS,
        groupBy: 'day',
        rows: [{ period: '2026-12-09', ...ZERO, byPlan: [] }],
      }),
    ).toEqual([{ label: '09/12/2026' }]);
    expect(
      revenueChartData({
        ...STATS,
        groupBy: 'year',
        rows: [{ period: '2026', ...ZERO, byPlan: [] }],
      }),
    ).toEqual([{ label: '2026' }]);
  });
});
