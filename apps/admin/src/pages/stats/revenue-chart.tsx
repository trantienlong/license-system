import { formatVnd, type RevenueStats } from '@license-system/shared';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { revenueChartData, revenueChartSeries } from './revenue-chart-data';

export interface RevenueChartProps {
  stats: RevenueStats;
}

/**
 * Biểu đồ cột chồng thực thu theo kỳ (Story 6.3, UX 3.10): mỗi gói có đơn trong khoảng một phần của
 * cột, đơn không gói ghi "Tự nhập". Tooltip và trục tiền hiện bằng `formatVnd` (trục chỉ có mốc số
 * nguyên).
 */
export function RevenueChart({ stats }: RevenueChartProps) {
  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={revenueChartData(stats)} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis
          allowDecimals={false}
          tickFormatter={(value: number) => formatVnd(value)}
          width={120}
        />
        <Tooltip formatter={(value) => formatVnd(Number(value))} />
        <Legend />
        {revenueChartSeries(stats).map((series) => (
          <Bar
            key={series.dataKey}
            dataKey={series.dataKey}
            name={series.name}
            stackId={series.stackId}
            fill={series.fill}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
