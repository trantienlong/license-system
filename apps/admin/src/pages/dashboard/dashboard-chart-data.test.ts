import { DASHBOARD_CARDS, type DashboardCards } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { CHART_COLORS } from '../../utils/chart-colors';
import {
  dashboardCardValue,
  dayChartData,
  dayLabel,
  monthChartData,
  planShareChartData,
  revenueChangeText,
  topStaffChartData,
} from './dashboard-chart-data';

const CARDS: DashboardCards = {
  totalCustomers: 1234,
  active: 6,
  trial: 1,
  expiringSoon: 2,
  expired: 1,
  pendingPayment: 1,
  online: 1,
  revenueToday: 500_000,
  revenueMonth: 1_250_000,
  revenuePrevMonth: 400_000,
  revenueMonthChange: 213,
  ordersMonth: 3,
};

/** Khoảng trắng không ngắt của `formatVnd` đổi về dấu cách. */
function plain(text: string): string {
  return text.replace(/\u00a0/g, ' ');
}

describe('dayLabel', () => {
  it('shows a VN day as DD/MM', () => {
    expect(dayLabel('2026-12-10')).toBe('10/12');
    expect(dayLabel('2027-01-01')).toBe('01/01');
  });
});

describe('dayChartData', () => {
  it('has one point per day, labelled DD/MM, in the order of the API', () => {
    expect(
      dayChartData([
        { period: '2026-12-08', value: 3 },
        { period: '2026-12-09', value: 0 },
        { period: '2026-12-10', value: 500_000 },
      ]),
    ).toEqual([
      { label: '08/12', value: 3 },
      { label: '09/12', value: 0 },
      { label: '10/12', value: 500_000 },
    ]);
  });
});

describe('monthChartData', () => {
  it('has one point per month, labelled MM/YYYY, across the year change', () => {
    expect(
      monthChartData([
        { period: '2026-12', value: 900_000 },
        { period: '2027-01', value: 0 },
      ]),
    ).toEqual([
      { label: '12/2026', value: 900_000 },
      { label: '01/2027', value: 0 },
    ]);
  });
});

describe('planShareChartData', () => {
  it('names each plan, calls the order without plan Tự nhập and colors them in turn', () => {
    expect(
      planShareChartData([
        { planId: 'p1', planName: 'Gói 1 tháng', revenue: 700_000 },
        { planId: 'p2', planName: 'Gói 1 năm', revenue: 200_000 },
        { planId: null, planName: null, revenue: 150_000 },
      ]),
    ).toEqual([
      { name: 'Gói 1 tháng', revenue: 700_000, fill: CHART_COLORS[0] },
      { name: 'Gói 1 năm', revenue: 200_000, fill: CHART_COLORS[1] },
      { name: 'Tự nhập', revenue: 150_000, fill: CHART_COLORS[2] },
    ]);
  });

  it('leaves out a plan with no revenue (nothing to draw)', () => {
    expect(
      planShareChartData([
        { planId: 'p1', planName: 'Gói 1 tháng', revenue: 0 },
        { planId: null, planName: null, revenue: 150_000 },
      ]),
    ).toEqual([{ name: 'Tự nhập', revenue: 150_000, fill: CHART_COLORS[0] }]);
    expect(planShareChartData([{ planId: 'p1', planName: 'Gói 1 tháng', revenue: 0 }])).toEqual([]);
    expect(planShareChartData([])).toEqual([]);
  });
});

describe('topStaffChartData', () => {
  it('keeps the order of the API and marks a deleted staff', () => {
    expect(
      topStaffChartData([
        { staffId: 'a', fullName: 'Trần Văn An', deleted: false, orders: 3, revenue: 900_000 },
        { staffId: 'c', fullName: 'Phạm Thị Cúc', deleted: true, orders: 1, revenue: 300_000 },
        { staffId: 'd', fullName: '', deleted: true, orders: 1, revenue: 100_000 },
      ]),
    ).toEqual([
      { name: 'Trần Văn An', revenue: 900_000 },
      { name: 'Phạm Thị Cúc (đã xóa)', revenue: 300_000 },
      { name: '(đã xóa)', revenue: 100_000 },
    ]);
  });
});

describe('dashboardCardValue', () => {
  it('formats money with formatVnd and counts with a dot every thousand', () => {
    expect(
      DASHBOARD_CARDS.map((card) => [card.label, plain(dashboardCardValue(card, CARDS))]),
    ).toEqual([
      ['Tổng khách', '1.234'],
      ['Đang hoạt động', '6'],
      ['Dùng thử', '1'],
      ['Sắp hết hạn', '2'],
      ['Đã hết hạn', '1'],
      ['Chờ thanh toán', '1'],
      ['Đang online', '1'],
      ['Doanh thu hôm nay', '500.000 ₫'],
      ['Doanh thu tháng', '1.250.000 ₫'],
      ['Số đơn tháng', '3'],
    ]);
  });
});

describe('revenueChangeText', () => {
  it('compares with last month, with a sign', () => {
    expect(revenueChangeText(125)).toBe('+125% so với tháng trước');
    expect(revenueChangeText(-20)).toBe('-20% so với tháng trước');
    expect(revenueChangeText(0)).toBe('0% so với tháng trước');
  });

  it('says nothing when last month had no revenue', () => {
    expect(revenueChangeText(null)).toBeNull();
  });
});
