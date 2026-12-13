import { formatOneDecimal, type UsageShare } from '@license-system/shared';
import { Empty } from 'antd';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CHART_COLORS } from '../../utils/chart-colors';
import { shareChartData, type DauPoint, type HoursPoint } from './usage-chart-data';

const CHART_HEIGHT = 280;
const MARGIN = { top: 8, right: 16, bottom: 8, left: 8 };
const NO_SESSIONS_TEXT = 'Không có phiên nào trong khoảng này.';

/**
 * Biểu đồ đường số khách hoạt động mỗi ngày (DAU, Story 6.5, UX 3.10). Khoảng một ngày (ví dụ "Hôm
 * nay") chỉ có một điểm, đường dài 0 không thấy được, nên khi đó vẽ chấm.
 */
export function DauChart({ data }: { data: readonly DauPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <LineChart data={[...data]} margin={MARGIN}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Line
          type="monotone"
          dataKey="activeCustomers"
          name="Khách hoạt động"
          stroke={CHART_COLORS[0]}
          dot={data.length === 1}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

/**
 * Biểu đồ cột tổng giờ theo ngày hoặc tháng. Trục chỉ có mốc giờ nguyên (mốc lẻ như 0,25 làm tròn
 * một chữ số sẽ lệch vị trí); tooltip hiện giờ một chữ số thập phân.
 */
export function HoursChart({ data }: { data: readonly HoursPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={[...data]} margin={MARGIN}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis allowDecimals={false} tickFormatter={(value: number) => formatOneDecimal(value)} />
        <Tooltip formatter={(value) => `${formatOneDecimal(Number(value))} giờ`} />
        <Bar dataKey="hours" name="Tổng giờ" fill={CHART_COLORS[0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Biểu đồ tròn số phiên theo phiên bản app hoặc hệ điều hành; giá trị không rõ ghi "Không rõ".
 * Không có phiên nào thì hiện `Empty`.
 */
export function ShareChart({ shares }: { shares: readonly UsageShare[] }) {
  if (shares.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={NO_SESSIONS_TEXT} />;
  }
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <PieChart>
        <Pie
          data={shareChartData(shares)}
          dataKey="sessions"
          nameKey="name"
          outerRadius="70%"
          label
          isAnimationActive={false}
        />
        <Tooltip formatter={(value) => `${formatOneDecimal(Number(value))} phiên`} />
        <Legend />
      </PieChart>
    </ResponsiveContainer>
  );
}
