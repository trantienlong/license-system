import {
  AdminRole,
  formatHours,
  type UsageQueryInput,
  type UsageTopCustomer,
} from '@license-system/shared';
import {
  Alert,
  Card,
  Col,
  Flex,
  Row,
  Segmented,
  Select,
  Skeleton,
  Statistic,
  Table,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePlans } from '../../api/plans';
import { useUsage } from '../../api/stats';
import { DateRangeFilter } from '../../components/date-range-filter';
import { ExportButton } from '../../components/export-button';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { defaultDateRange } from '../../utils/date-range-presets';
import {
  USAGE_HOURS_GROUP_BY_OPTIONS,
  dauChartData,
  formatSessionMinutes,
  hoursChartData,
  type UsageHoursGroupBy,
} from './usage-chart-data';
import { DauChart, HoursChart, ShareChart } from './usage-charts';

const { Title } = Typography;

const COLUMNS: TableColumnsType<UsageTopCustomer> = [
  { title: 'Mã', dataIndex: 'code', key: 'code' },
  { title: 'Họ tên', dataIndex: 'fullName', key: 'fullName' },
  {
    title: 'Tổng giờ',
    dataIndex: 'minutes',
    key: 'minutes',
    align: 'right',
    render: (minutes: number) => formatHours(minutes),
  },
];

/** Thông điệp lỗi: lỗi tham số thì câu của trường đầu tiên (ví dụ khoảng quá dài), còn lại theo mã. */
function errorText(err: unknown): string {
  return apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err);
}

/**
 * Trang Sử dụng `/stats/usage` (Story 6.5, FR-101, UX 3.10): thời gian dùng phần mềm của khách trong
 * phạm vi, theo ngày giờ VN. Thanh lọc: khoảng thời gian (FR-107, mặc định "Tháng này"), Gói (gói
 * hiện tại của khách), và Nhân viên (người phụ trách, chỉ ADMIN; STAFF luôn chỉ thấy khách của mình).
 * Hai thẻ tổng (tổng giờ, trung bình mỗi phiên), biểu đồ đường DAU, biểu đồ cột tổng giờ theo ngày /
 * tháng, bảng top khách (bấm một dòng mở tab Sử dụng của khách), hai biểu đồ tròn phiên bản app và hệ
 * điều hành; [Xuất Excel] tải chuỗi theo ngày cùng bộ lọc.
 */
export function UsagePage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const navigate = useNavigate();
  const [range, setRange] = useState(() => defaultDateRange());
  const [planId, setPlanId] = useState<string>();
  const [staffId, setStaffId] = useState<string>();
  const [hoursBy, setHoursBy] = useState<UsageHoursGroupBy>('day');
  const plans = usePlans();
  const query = {
    from: range.from,
    to: range.to,
    planId,
    staffId: isAdmin ? staffId : undefined,
  } satisfies UsageQueryInput;
  const usage = useUsage(query);

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Sử dụng
        </Title>
        <ExportButton path="/stats/usage" params={query} />
      </Flex>
      <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
        <DateRangeFilter value={range} onChange={setRange} />
        <Select
          aria-label="Gói"
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="Gói"
          options={(plans.data ?? []).map((plan) => ({ value: plan.id, label: plan.name }))}
          loading={plans.isLoading}
          value={planId}
          onChange={(value?: string) => setPlanId(value)}
          style={{ width: 180 }}
        />
        {isAdmin && me && (
          <StaffSelect me={me} label="Nhân viên" value={staffId} onChange={setStaffId} />
        )}
      </Flex>
      {usage.error && (
        <Alert type="error" showIcon title={errorText(usage.error)} style={{ marginBottom: 16 }} />
      )}
      {usage.isPending && <Skeleton active paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {usage.data && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={12} md={8} xl={6}>
              <Card size="small">
                <Statistic
                  title="Tổng giờ"
                  value={usage.data.total.minutes}
                  formatter={(value) => formatHours(Number(value))}
                />
              </Card>
            </Col>
            <Col xs={12} md={8} xl={6}>
              <Card size="small">
                <Statistic
                  title="Trung bình mỗi phiên"
                  value={usage.data.total.avgSessionMinutes ?? 0}
                  formatter={() => formatSessionMinutes(usage.data.total.avgSessionMinutes)}
                />
              </Card>
            </Col>
          </Row>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} xl={12}>
              <Card size="small" title="Khách hoạt động mỗi ngày">
                <DauChart data={dauChartData(usage.data)} />
              </Card>
            </Col>
            <Col xs={24} xl={12}>
              <Card
                size="small"
                title="Tổng giờ"
                extra={
                  <Segmented<UsageHoursGroupBy>
                    aria-label="Tổng giờ theo"
                    size="small"
                    options={[...USAGE_HOURS_GROUP_BY_OPTIONS]}
                    value={hoursBy}
                    onChange={setHoursBy}
                  />
                }
              >
                <HoursChart data={hoursChartData(usage.data, hoursBy)} />
              </Card>
            </Col>
          </Row>
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={12}>
              <Card size="small" title="Top khách dùng nhiều nhất">
                <Table<UsageTopCustomer>
                  size="small"
                  rowKey="customerId"
                  columns={COLUMNS}
                  dataSource={usage.data.topCustomers}
                  loading={usage.isFetching}
                  pagination={false}
                  onRow={(row) => ({
                    onClick: () => void navigate(`/customers/${row.customerId}?tab=usage`),
                    style: { cursor: 'pointer' },
                  })}
                />
              </Card>
            </Col>
            <Col xs={24} md={12} xl={6}>
              <Card size="small" title="Phiên bản app">
                <ShareChart shares={usage.data.appVersions} />
              </Card>
            </Col>
            <Col xs={24} md={12} xl={6}>
              <Card size="small" title="Hệ điều hành">
                <ShareChart shares={usage.data.osList} />
              </Card>
            </Col>
          </Row>
        </>
      )}
    </>
  );
}
