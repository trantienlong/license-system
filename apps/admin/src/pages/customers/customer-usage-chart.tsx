import { formatOneDecimal, type CustomerUsage } from '@license-system/shared';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART_COLORS } from '../../utils/chart-colors';
import { customerUsageChartData } from './customer-usage-chart-data';

/** Biểu đồ cột phút sử dụng mỗi ngày của một khách (tab Sử dụng, UX 3.5), nhãn trục `DD/MM`. */
export function CustomerMinutesChart({ usage }: { usage: CustomerUsage }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart
        data={customerUsageChartData(usage)}
        margin={{ top: 8, right: 16, bottom: 8, left: 8 }}
      >
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis allowDecimals={false} />
        <Tooltip formatter={(value) => `${formatOneDecimal(Number(value))} phút`} />
        <Bar dataKey="minutes" name="Phút" fill={CHART_COLORS[0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
