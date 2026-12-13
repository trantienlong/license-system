import type { LoginStats } from '@license-system/shared';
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
import { LOGIN_CHART_SERIES, loginChartData } from './logins-chart-data';

export interface LoginsChartProps {
  stats: Pick<LoginStats, 'days'>;
}

/**
 * Biểu đồ cột chồng số lượt đăng nhập thành công (xanh) / thất bại (đỏ) theo ngày VN (Story 6.6, UX
 * 3.10). Trục số lượt chỉ có mốc nguyên.
 */
export function LoginsChart({ stats }: LoginsChartProps) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={loginChartData(stats)} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Legend />
        {LOGIN_CHART_SERIES.map((series) => (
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
