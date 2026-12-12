import {
  AdminRole,
  DEFAULT_PAGE_SIZE,
  ORDER_STATUS_LABELS,
  OrderStatus,
  type OrderDateField,
  type OrderListItem,
  type OrderListQueryInput,
} from '@license-system/shared';
import {
  Alert,
  Button,
  DatePicker,
  Empty,
  Flex,
  Select,
  Skeleton,
  Table,
  Typography,
  type TableProps,
} from 'antd';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useOrders } from '../../api/orders';
import { usePlans } from '../../api/plans';
import { ExportButton } from '../../components/export-button';
import { orderColumns, type OrderColumnKey } from '../../components/order-columns';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';

const { Title } = Typography;
const { RangePicker } = DatePicker;

const EMPTY_TEXT = 'Chưa có đơn nào. Đơn được tạo khi tạo khách hoặc gia hạn.';
const NO_MATCH_TEXT = 'Không có đơn nào khớp bộ lọc.';
const OPEN_CUSTOMERS = 'Mở danh sách khách';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const DATE_FORMAT = 'DD/MM/YYYY';
const QUERY_DATE_FORMAT = 'YYYY-MM-DD';

const STATUS_OPTIONS = Object.values(OrderStatus).map((status) => ({
  value: status,
  label: ORDER_STATUS_LABELS[status],
}));

const DATE_FIELD_LABELS: Readonly<Record<OrderDateField, string>> = {
  createdAt: 'Ngày tạo',
  paidAt: 'Ngày thu',
};
const DATE_FIELD_OPTIONS = (Object.keys(DATE_FIELD_LABELS) as OrderDateField[]).map((field) => ({
  value: field,
  label: DATE_FIELD_LABELS[field],
}));

/** Cột theo thứ tự UX 3.8 (Story 2.12 TCCN 5), cộng cột Thao tác. */
const COLUMN_KEYS: readonly OrderColumnKey[] = [
  'transferCode',
  'customer',
  'type',
  'terms',
  'amountReceived',
  'status',
  'createdBy',
  'confirmedBy',
  'createdAt',
  'actions',
];
const COLUMNS = orderColumns(COLUMN_KEYS);

interface Filters {
  status?: OrderStatus;
  /** Mốc mà khoảng ngày so: ngày tạo (mặc định) hoặc ngày thu. */
  dateField: OrderDateField;
  dates?: [Dayjs | null, Dayjs | null] | null;
  planId?: string;
  createdById?: string;
}

const INITIAL_FILTERS: Filters = { dateField: 'createdAt' };

/** Có bộ lọc thật (chỉ đổi "Theo ngày" mà chưa chọn ngày thì chưa lọc gì). */
function hasFilters(filters: Filters): boolean {
  return Boolean(
    filters.status ||
    filters.planId ||
    filters.createdById ||
    filters.dates?.some((day) => day !== null),
  );
}

/** Bộ lọc đang áp dụng, không có phân trang (dùng chung cho danh sách và Xuất Excel). */
function filterQuery(filters: Filters) {
  const [from, to] = filters.dates ?? [];
  return {
    status: filters.status,
    dateField: filters.dateField,
    from: from?.format(QUERY_DATE_FORMAT),
    to: to?.format(QUERY_DATE_FORMAT),
    planId: filters.planId,
    createdById: filters.createdById,
  } satisfies OrderListQueryInput;
}

function toQuery(filters: Filters, page: number, pageSize: number): OrderListQueryInput {
  return { page, pageSize, ...filterQuery(filters) };
}

/**
 * Trang Đơn hàng `/orders` (Story 2.12, FR-53, UX 3.8): mọi đơn trong phạm vi, mới nhất trước, lọc và
 * phân trang ở server. Bộ lọc: Trạng thái, Theo ngày (ngày tạo / ngày thu) + khoảng ngày, Gói; ADMIN
 * có thêm Người tạo (STAFF luôn chỉ thấy đơn của khách mình). Đổi bộ lọc thì về trang 1. Bấm tên khách
 * mở trang chi tiết khách; cột Thao tác dùng chung với tab Giao dịch (`OrderActions`). [Xuất Excel]
 * tải mọi đơn khớp bộ lọc đang áp dụng (Story 6.1).
 */
export function OrdersPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const orders = useOrders(toQuery(filters, page, pageSize));
  const plans = usePlans();

  const updateFilters = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };

  const onTableChange: TableProps<OrderListItem>['onChange'] = (pagination, _f, _s, extra) => {
    if (extra.action === 'paginate') {
      const nextPageSize = pagination.pageSize ?? pageSize;
      setPage(nextPageSize === pageSize ? (pagination.current ?? 1) : 1);
      setPageSize(nextPageSize);
    }
  };

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Đơn hàng
        </Title>
        <ExportButton path="/orders" params={filterQuery(filters)} />
      </Flex>
      <Flex wrap gap={12} style={{ marginBottom: 16 }}>
        <Select
          aria-label="Trạng thái"
          allowClear
          placeholder="Trạng thái"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(status?: OrderStatus) => updateFilters({ status })}
          style={{ width: 180 }}
        />
        <Select
          aria-label="Theo ngày"
          options={DATE_FIELD_OPTIONS}
          value={filters.dateField}
          onChange={(dateField: OrderDateField) => updateFilters({ dateField })}
          style={{ width: 140 }}
        />
        <RangePicker
          aria-label="Khoảng ngày"
          format={DATE_FORMAT}
          placeholder={['Từ ngày', 'Đến ngày']}
          value={filters.dates}
          onChange={(dates) => updateFilters({ dates })}
        />
        <Select
          aria-label="Gói"
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="Gói"
          options={(plans.data ?? []).map((plan) => ({ value: plan.id, label: plan.name }))}
          loading={plans.isLoading}
          value={filters.planId}
          onChange={(planId?: string) => updateFilters({ planId })}
          style={{ width: 180 }}
        />
        {isAdmin && me && (
          <StaffSelect
            me={me}
            label="Người tạo"
            value={filters.createdById}
            onChange={(createdById) => updateFilters({ createdById })}
          />
        )}
      </Flex>
      {orders.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(orders.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {orders.isPending && <Skeleton active title={false} paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng. */}
      {orders.data && (
        <Table<OrderListItem>
          rowKey="id"
          columns={COLUMNS}
          dataSource={orders.data.items}
          loading={orders.isFetching}
          scroll={{ x: 'max-content' }}
          onChange={onTableChange}
          locale={{
            emptyText: hasFilters(filters) ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={NO_MATCH_TEXT} />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT}>
                <Button type="primary" onClick={() => navigate('/customers')}>
                  {OPEN_CUSTOMERS}
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total: orders.data.total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} đơn`,
          }}
        />
      )}
    </>
  );
}
