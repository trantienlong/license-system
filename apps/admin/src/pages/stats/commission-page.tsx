import {
  AdminRole,
  type CommissionQueryInput,
  type CommissionRow,
  type CommissionTotals,
  commissionStaffLabel,
  formatCommissionRates,
} from '@license-system/shared';
import { Alert, Flex, Skeleton, Table, Typography, type TableColumnsType } from 'antd';
import { useState } from 'react';
import { useCommission } from '../../api/stats';
import { DateRangeFilter } from '../../components/date-range-filter';
import { ExportButton } from '../../components/export-button';
import { Money } from '../../components/money';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { defaultDateRange } from '../../utils/date-range-presets';
import { formatCount } from '../../utils/format-count';

const { Title } = Typography;

const EMPTY_TEXT = 'Không có đơn nào trong khoảng này.';

const COLUMNS: TableColumnsType<CommissionRow> = [
  {
    title: 'Nhân viên',
    key: 'staff',
    render: (_value: unknown, row: CommissionRow) => commissionStaffLabel(row),
  },
  {
    title: 'Số đơn',
    dataIndex: 'orders',
    key: 'orders',
    align: 'right',
    render: (value: number) => formatCount(value),
  },
  {
    title: 'Thực thu',
    dataIndex: 'revenue',
    key: 'revenue',
    align: 'right',
    render: (value: number) => <Money value={value} />,
  },
  {
    title: 'Tỉ lệ',
    dataIndex: 'rates',
    key: 'rates',
    align: 'right',
    render: (rates: number[]) => formatCommissionRates(rates),
  },
  {
    title: 'Hoa hồng',
    dataIndex: 'commission',
    key: 'commission',
    align: 'right',
    render: (value: number) => <Money value={value} />,
  },
];

/** Dòng "Tổng" ở cuối bảng: Σ các dòng (cột Tỉ lệ để trống). */
function TotalRow({ total }: { total: CommissionTotals }) {
  return (
    <Table.Summary.Row>
      <Table.Summary.Cell index={0}>
        <strong>Tổng</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={1} align="right">
        <strong>{formatCount(total.orders)}</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={2} align="right">
        <strong>
          <Money value={total.revenue} />
        </strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={3} />
      <Table.Summary.Cell index={4} align="right">
        <strong>
          <Money value={total.commission} />
        </strong>
      </Table.Summary.Cell>
    </Table.Summary.Row>
  );
}

/** Thông điệp lỗi: lỗi tham số thì câu của trường đầu tiên, còn lại theo mã. */
function errorText(err: unknown): string {
  return apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err);
}

/**
 * Trang Hoa hồng `/stats/commission` (Story 6.8, FR-106, UX 3.10): đơn hoàn tất theo ngày nhận tiền
 * giờ VN, mỗi người được tính doanh số một dòng (số đơn, thực thu, các tỉ lệ đã chốt trên đơn, tiền
 * hoa hồng) và dòng tổng. Thanh lọc: khoảng thời gian (FR-107, mặc định "Tháng này") và Nhân viên
 * (chỉ ADMIN; STAFF luôn chỉ thấy dòng của mình). [Xuất Excel] tải file cùng bộ lọc.
 */
export function CommissionPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const [range, setRange] = useState(() => defaultDateRange());
  const [staffId, setStaffId] = useState<string>();
  const query = {
    from: range.from,
    to: range.to,
    staffId: isAdmin ? staffId : undefined,
  } satisfies CommissionQueryInput;
  const commission = useCommission(query);

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Hoa hồng
        </Title>
        <ExportButton path="/stats/commission" params={query} />
      </Flex>
      <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
        <DateRangeFilter value={range} onChange={setRange} />
        {isAdmin && me && (
          <StaffSelect me={me} label="Nhân viên" value={staffId} onChange={setStaffId} />
        )}
      </Flex>
      {commission.error && (
        <Alert
          type="error"
          showIcon
          title={errorText(commission.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {commission.isPending && <Skeleton active paragraph={{ rows: 6 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {commission.data && (
        <Table<CommissionRow>
          rowKey="staffId"
          columns={COLUMNS}
          dataSource={commission.data.rows}
          loading={commission.isFetching}
          locale={{ emptyText: EMPTY_TEXT }}
          scroll={{ x: 'max-content' }}
          pagination={false}
          summary={() =>
            commission.data.rows.length > 0 ? (
              <Table.Summary>
                <TotalRow total={commission.data.total} />
              </Table.Summary>
            ) : null
          }
        />
      )}
    </>
  );
}
