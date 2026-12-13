import { formatVnd, type DashboardSummary } from '@license-system/shared';
import { Card, Col, Empty, Row } from 'antd';
import type { ReactNode } from 'react';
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
import { formatCount } from '../../utils/format-count';
import {
  dayChartData,
  monthChartData,
  planShareChartData,
  topStaffChartData,
  type DashboardChartPoint,
} from './dashboard-chart-data';

const CHART_HEIGHT = 260;
const MARGIN = { top: 8, right: 16, bottom: 8, left: 8 };
/** Độ rộng trục tiền (`1.250.000.000 ₫`). */
const MONEY_AXIS_WIDTH = 110;
const NO_REVENUE_TEXT = 'Chưa có thực thu tháng này.';

function money(value: unknown): string {
  return formatVnd(Number(value));
}

function count(value: unknown): string {
  return formatCount(Number(value));
}

interface PointChartProps {
  data: readonly DashboardChartPoint[];
  /** Tên của giá trị trong tooltip, ví dụ "Thực thu", "Khách mới". */
  name: string;
  /** Giá trị là tiền (`formatVnd`); còn lại là số đếm. */
  isMoney: boolean;
}

/** Biểu đồ cột theo ngày hoặc tháng; trục chỉ có mốc số nguyên. */
function PointBarChart({ data, name, isMoney }: PointChartProps) {
  const format = isMoney ? money : count;
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={[...data]} margin={MARGIN}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis
          allowDecimals={false}
          tickFormatter={format}
          width={isMoney ? MONEY_AXIS_WIDTH : undefined}
        />
        <Tooltip formatter={format} />
        <Bar dataKey="value" name={name} fill={CHART_COLORS[0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Biểu đồ đường thực thu theo tháng. */
function MonthRevenueChart({ data }: { data: readonly DashboardChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <LineChart data={[...data]} margin={MARGIN}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" />
        <YAxis allowDecimals={false} tickFormatter={money} width={MONEY_AXIS_WIDTH} />
        <Tooltip formatter={money} />
        <Line type="monotone" dataKey="value" name="Thực thu" stroke={CHART_COLORS[0]} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Biểu đồ tròn thực thu tháng này theo gói ("Tự nhập" là đơn không gói). */
function PlanShareChart({ summary }: { summary: DashboardSummary }) {
  const data = planShareChartData(summary.planShare);
  if (data.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={NO_REVENUE_TEXT} />;
  }
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <PieChart>
        <Pie
          data={data}
          dataKey="revenue"
          nameKey="name"
          outerRadius="70%"
          isAnimationActive={false}
        />
        <Tooltip formatter={money} />
        <Legend />
      </PieChart>
    </ResponsiveContainer>
  );
}

/** Thanh ngang thực thu tháng này của tối đa 5 người được tính doanh số (chỉ ADMIN). */
function TopStaffChart({ rows }: { rows: NonNullable<DashboardSummary['topStaff']> }) {
  if (rows.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={NO_REVENUE_TEXT} />;
  }
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={topStaffChartData(rows)} layout="vertical" margin={MARGIN}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" allowDecimals={false} tickFormatter={money} />
        <YAxis type="category" dataKey="name" width={140} />
        <Tooltip formatter={money} />
        <Bar dataKey="revenue" name="Thực thu" fill={CHART_COLORS[0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function ChartCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Col xs={24} lg={12}>
      <Card size="small" title={title} style={{ height: '100%' }}>
        {children}
      </Card>
    </Col>
  );
}

export interface DashboardChartsProps {
  summary: DashboardSummary;
}

/**
 * Lưới biểu đồ hai cột của Dashboard (UX 3.2): Doanh thu 30 ngày (cột) | Doanh thu 12 tháng (đường)
 * · Khách mới theo tháng | Lượt đăng nhập 30 ngày · Tỉ trọng doanh thu theo gói (tròn) | Top 5 nhân
 * viên (thanh ngang, chỉ khi API trả `topStaff`, tức người xem là ADMIN). Tiền trên trục và tooltip
 * bằng `formatVnd`.
 */
export function DashboardCharts({ summary }: DashboardChartsProps) {
  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      <ChartCard title="Doanh thu 30 ngày">
        <PointBarChart data={dayChartData(summary.revenueDays)} name="Thực thu" isMoney />
      </ChartCard>
      <ChartCard title="Doanh thu 12 tháng">
        <MonthRevenueChart data={monthChartData(summary.revenueMonths)} />
      </ChartCard>
      <ChartCard title="Khách mới theo tháng">
        <PointBarChart
          data={monthChartData(summary.newCustomerMonths)}
          name="Khách mới"
          isMoney={false}
        />
      </ChartCard>
      <ChartCard title="Lượt đăng nhập 30 ngày">
        <PointBarChart
          data={dayChartData(summary.loginDays)}
          name="Lượt đăng nhập"
          isMoney={false}
        />
      </ChartCard>
      <ChartCard title="Tỉ trọng doanh thu theo gói">
        <PlanShareChart summary={summary} />
      </ChartCard>
      {summary.topStaff && (
        <ChartCard title="Top 5 nhân viên">
          <TopStaffChart rows={summary.topStaff} />
        </ChartCard>
      )}
    </Row>
  );
}
