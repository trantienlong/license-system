import {
  AdminRole,
  STATS_GROUP_BY,
  STATS_GROUP_BY_LABELS,
  formatStatsPeriod,
  formatVnd,
  type RevenueQueryInput,
  type RevenueRow,
  type RevenueTotals,
  type StatsGroupBy,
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
import { usePlans } from '../../api/plans';
import { useRevenue } from '../../api/stats';
import { DateRangeFilter } from '../../components/date-range-filter';
import { ExportButton } from '../../components/export-button';
import { Money } from '../../components/money';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { defaultDateRange } from '../../utils/date-range-presets';
import { RevenueChart } from './revenue-chart';

const { Title } = Typography;

const GROUP_BY_OPTIONS = STATS_GROUP_BY.map((groupBy) => ({
  value: groupBy,
  label: STATS_GROUP_BY_LABELS[groupBy],
}));

/** Số đếm nhóm nghìn bằng dấu chấm (`1234` → `1.234`), như tiền. */
function formatCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Sáu thẻ tổng theo thứ tự UX 3.10: ba số đếm rồi ba số tiền. */
const CARDS: readonly { key: keyof RevenueTotals; title: string; money: boolean }[] = [
  { key: 'orders', title: 'Số đơn', money: false },
  { key: 'newCustomers', title: 'Khách mới', money: false },
  { key: 'renewals', title: 'Lượt gia hạn', money: false },
  { key: 'listTotal', title: 'Tổng gốc', money: true },
  { key: 'discount', title: 'Giảm giá', money: true },
  { key: 'revenue', title: 'Thực thu', money: true },
];

function columns(groupBy: StatsGroupBy): TableColumnsType<RevenueRow> {
  return [
    {
      title: 'Kỳ',
      dataIndex: 'period',
      key: 'period',
      render: (period: string) => formatStatsPeriod(period, groupBy),
    },
    ...CARDS.map((card) => ({
      title: card.title,
      dataIndex: card.key,
      key: card.key,
      align: 'right' as const,
      render: (value: number) => (card.money ? <Money value={value} /> : formatCount(value)),
    })),
  ];
}

/** Thông điệp lỗi: lỗi tham số thì câu của trường đầu tiên (ví dụ khoảng quá dài), còn lại theo mã. */
function errorText(err: unknown): string {
  return apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err);
}

/**
 * Trang Doanh thu `/stats/revenue` (Story 6.3, FR-104, UX 3.10): đơn hoàn tất theo ngày nhận tiền giờ
 * VN. Thanh lọc: khoảng thời gian (FR-107, mặc định "Tháng này"), Nhóm theo (Ngày | Tháng | Năm),
 * Gói, và Nhân viên (người được tính doanh số, chỉ ADMIN; STAFF luôn chỉ thấy số của mình). Sáu thẻ
 * tổng, biểu đồ cột chồng thực thu theo gói, bảng mỗi kỳ một dòng; [Xuất Excel] tải file cùng bộ lọc.
 */
export function RevenuePage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const [range, setRange] = useState(() => defaultDateRange());
  const [groupBy, setGroupBy] = useState<StatsGroupBy>('day');
  const [planId, setPlanId] = useState<string>();
  const [staffId, setStaffId] = useState<string>();
  const plans = usePlans();
  const query = {
    from: range.from,
    to: range.to,
    groupBy,
    planId,
    staffId: isAdmin ? staffId : undefined,
  } satisfies RevenueQueryInput;
  const revenue = useRevenue(query);

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Doanh thu
        </Title>
        <ExportButton path="/stats/revenue" params={query} />
      </Flex>
      <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
        <DateRangeFilter value={range} onChange={setRange} />
        <Segmented<StatsGroupBy>
          aria-label="Nhóm theo"
          options={GROUP_BY_OPTIONS}
          value={groupBy}
          onChange={setGroupBy}
        />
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
      {revenue.error && (
        <Alert
          type="error"
          showIcon
          title={errorText(revenue.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {revenue.isPending && <Skeleton active paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {revenue.data && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            {CARDS.map((card) => (
              <Col key={card.key} xs={12} md={8} xl={4}>
                <Card size="small">
                  <Statistic
                    title={card.title}
                    value={revenue.data.total[card.key]}
                    formatter={(value) =>
                      card.money ? formatVnd(Number(value)) : formatCount(Number(value))
                    }
                  />
                </Card>
              </Col>
            ))}
          </Row>
          <Card size="small" title="Thực thu theo gói" style={{ marginBottom: 16 }}>
            <RevenueChart stats={revenue.data} />
          </Card>
          <Table<RevenueRow>
            rowKey="period"
            columns={columns(revenue.data.groupBy)}
            dataSource={revenue.data.rows}
            loading={revenue.isFetching}
            scroll={{ x: 'max-content' }}
            pagination={{ defaultPageSize: 50, hideOnSinglePage: true, showSizeChanger: false }}
          />
        </>
      )}
    </>
  );
}
