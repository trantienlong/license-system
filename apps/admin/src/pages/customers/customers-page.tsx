import {
  AdminRole,
  CUSTOMER_SEARCH_MAX_LENGTH,
  CustomerStatusFilter,
  DEFAULT_CUSTOMER_SORT,
  DEFAULT_PAGE_SIZE,
  type AdminMe,
  type CustomerCounts,
  type CustomerListItem,
  type CustomerListQueryInput,
  type CustomerSort,
} from '@license-system/shared';
import {
  Alert,
  Button,
  DatePicker,
  Empty,
  Flex,
  Input,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Typography,
  type TableColumnType,
  type TableColumnsType,
  type TableProps,
} from 'antd';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useCustomers } from '../../api/customers';
import { usePlans } from '../../api/plans';
import { useStaffList } from '../../api/staff';
import { CUSTOMER_STATUS_LABELS } from '../../components/customer-color';
import { DateTimeText } from '../../components/date-time-text';
import { DaysLeftTag } from '../../components/days-left-tag';
import { StatusTag } from '../../components/status-tag';
import { useMe } from '../../hooks/use-me';
import { useWarnDays } from '../../hooks/use-warn-days';
import { apiErrorMessage } from '../../utils/api-error';
import { formatVnDate } from '../../utils/vn-time';
import { CustomerActions } from './customer-actions';
import { CustomerCreateDrawer } from './customer-create-drawer';
import { CustomerTransferModal } from './customer-transfer-modal';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

const EMPTY = '—';
const CREATE_BUTTON = '+ Tạo khách';
const EMPTY_TEXT = 'Chưa có khách nào. Tạo khách đầu tiên';
const NO_MATCH_TEXT = 'Không có khách nào khớp bộ lọc.';
const SEARCH_PLACEHOLDER = 'Tìm theo mã, tên, username, SĐT';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const DATE_FORMAT = 'DD/MM/YYYY';
const QUERY_DATE_FORMAT = 'YYYY-MM-DD';
/** Số nhân viên tối đa của ô lọc Người phụ trách (một trang `GET /staff`). */
const OWNER_OPTIONS_PAGE_SIZE = 100;

/** Thẻ lọc nhanh: Tất cả, rồi từng bộ lọc trạng thái theo thứ tự UX 3.3. */
const ALL = 'ALL';
type QuickFilter = typeof ALL | CustomerStatusFilter;
const QUICK_FILTERS: readonly QuickFilter[] = [ALL, ...Object.values(CustomerStatusFilter)];
const QUICK_FILTER_LABELS: Readonly<Record<QuickFilter, string>> = {
  ALL: 'Tất cả',
  ...CUSTOMER_STATUS_LABELS,
};

const STATUS_OPTIONS = Object.values(CustomerStatusFilter).map((status) => ({
  value: status,
  label: CUSTOMER_STATUS_LABELS[status],
}));

const STATUS_FILTERS: readonly string[] = Object.values(CustomerStatusFilter);

/** `?status=` của URL (Story 5.3): chỉ nhận giá trị của `CustomerStatusFilter`, lạ thì bỏ qua. */
function parseStatusParam(value: string | null): CustomerStatusFilter | undefined {
  return value !== null && STATUS_FILTERS.includes(value)
    ? (value as CustomerStatusFilter)
    : undefined;
}

/** Cột sắp xếp được ở server (khóa cột = tên trường của `sort`). */
type SortField = 'code' | 'fullName' | 'expiresAt' | 'lastLoginAt';

interface Filters {
  q?: string;
  status?: CustomerStatusFilter;
  planId?: string;
  ownerId?: string;
  expires?: [Dayjs | null, Dayjs | null] | null;
}

function hasFilters(filters: Filters): boolean {
  return Boolean(
    filters.q ||
    filters.status ||
    filters.planId ||
    filters.ownerId ||
    filters.expires?.some((day) => day !== null),
  );
}

function toQuery(
  filters: Filters,
  page: number,
  pageSize: number,
  sort: CustomerSort,
): CustomerListQueryInput {
  const [from, to] = filters.expires ?? [];
  return {
    page,
    pageSize,
    sort,
    q: filters.q,
    status: filters.status,
    planId: filters.planId,
    ownerId: filters.ownerId,
    expiresFrom: from?.format(QUERY_DATE_FORMAT),
    expiresTo: to?.format(QUERY_DATE_FORMAT),
  };
}

function quickFilterLabel(filter: QuickFilter, counts: CustomerCounts | undefined): string {
  const label = QUICK_FILTER_LABELS[filter];
  return counts ? `${label} (${counts[filter]})` : label;
}

interface OwnerSelectProps {
  me: AdminMe;
  value: string | undefined;
  onChange: (ownerId: string | undefined) => void;
}

/** Ô lọc Người phụ trách (chỉ ADMIN): chính mình và các nhân viên. Chỉ render cho ADMIN. */
function OwnerSelect({ me, value, onChange }: OwnerSelectProps) {
  const staff = useStaffList({ page: 1, pageSize: OWNER_OPTIONS_PAGE_SIZE });
  const options = [
    { value: me.id, label: me.fullName },
    ...(staff.data?.items ?? []).map((item) => ({ value: item.id, label: item.fullName })),
  ];
  return (
    <Select
      aria-label="Người phụ trách"
      allowClear
      showSearch={{ optionFilterProp: 'label' }}
      placeholder="Người phụ trách"
      options={options}
      loading={staff.isLoading}
      value={value}
      onChange={(ownerId?: string) => onChange(ownerId)}
      style={{ width: 200 }}
    />
  );
}

/**
 * Trang Danh sách khách (UX 3.3, FR-22, FR-23): tìm, lọc, sắp xếp và phân trang ở server; thẻ lọc
 * nhanh có số đếm do server tính theo phạm vi. `?status=` của URL (Story 5.3) chọn sẵn bộ lọc trạng
 * thái. ADMIN thấy thêm người tạo, người phụ trách và ô lọc Người phụ trách. Cột Thao tác: [Xem] mở
 * trang chi tiết, menu ⋯ dùng chung với trang chi tiết (`CustomerActions`). Tạo khách xong thì chuyển
 * về trang chi tiết của khách mới. ADMIN chọn được nhiều dòng của trang hiện tại (Story 2.11) với thao
 * tác hàng loạt "Chuyển người phụ trách"; đổi bộ lọc, trang, sắp xếp hoặc chuyển xong thì bỏ chọn.
 */
export function CustomersPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const warnDays = useWarnDays();
  const [searchParams] = useSearchParams();
  const statusParam = parseStatusParam(searchParams.get('status'));
  const [filters, setFilters] = useState<Filters>(() =>
    statusParam ? { status: statusParam } : {},
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [sort, setSort] = useState<CustomerSort>(DEFAULT_CUSTOMER_SORT);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [transferOpen, setTransferOpen] = useState(false);
  const [lastStatusParam, setLastStatusParam] = useState(statusParam);
  // `?status=` đổi khi trang đang mở (ví dụ [Xem danh sách] của hộp thoại tóm tắt khi đăng nhập):
  // áp bộ lọc trạng thái mới từ trang 1. Bộ lọc không được ghi ngược lên URL.
  if (statusParam !== lastStatusParam) {
    setLastStatusParam(statusParam);
    if (statusParam) {
      setFilters((current) => ({ ...current, status: statusParam }));
      setPage(1);
      setSelectedIds([]);
    }
  }
  const customers = useCustomers(toQuery(filters, page, pageSize, sort));
  const plans = usePlans();
  /** Các dòng đã chọn còn trên trang đang hiện. */
  const selectedRows = (customers.data?.items ?? []).filter((item) =>
    selectedIds.includes(item.id),
  );

  const clearSelection = () => setSelectedIds([]);

  const updateFilters = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
    clearSelection();
  };

  const openCreate = () => setDrawerOpen(true);

  const sortOrderOf = (field: SortField): TableColumnType<CustomerListItem>['sortOrder'] => {
    if (sort === `${field}:asc`) return 'ascend';
    if (sort === `${field}:desc`) return 'descend';
    return null;
  };

  const sortable = (field: SortField) => ({
    key: field,
    sorter: true,
    sortOrder: sortOrderOf(field),
  });

  const onTableChange: TableProps<CustomerListItem>['onChange'] = (
    pagination,
    _tableFilters,
    sorter,
    extra,
  ) => {
    if (extra.action === 'sort') {
      clearSelection();
      const current = Array.isArray(sorter) ? sorter[0] : sorter;
      const field = current?.columnKey;
      setSort(
        current?.order && typeof field === 'string'
          ? (`${field}:${current.order === 'ascend' ? 'asc' : 'desc'}` as CustomerSort)
          : DEFAULT_CUSTOMER_SORT,
      );
      setPage(1);
      return;
    }
    if (extra.action === 'paginate') {
      clearSelection();
      const nextPageSize = pagination.pageSize ?? pageSize;
      setPage(nextPageSize === pageSize ? (pagination.current ?? 1) : 1);
      setPageSize(nextPageSize);
    }
  };

  const columns: TableColumnsType<CustomerListItem> = [
    { title: 'Mã', dataIndex: 'code', ...sortable('code') },
    {
      title: 'Họ tên / username',
      ...sortable('fullName'),
      render: (_, item) => (
        <Flex vertical>
          <span>{item.fullName}</span>
          <Text type="secondary">{item.username}</Text>
        </Flex>
      ),
    },
    { title: 'Gói', key: 'plan', render: (_, item) => item.plan?.name ?? EMPTY },
    {
      title: 'Hết hạn',
      ...sortable('expiresAt'),
      render: (_, item) => (
        <Space size={4} wrap>
          {item.expiresAt && <span>{formatVnDate(item.expiresAt)}</span>}
          <DaysLeftTag status={item.status} daysLeft={item.daysLeft} warnDays={warnDays} />
        </Space>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      render: (_, item) => (
        <StatusTag
          status={item.status}
          daysLeft={item.daysLeft}
          warnDays={warnDays}
          isTrial={item.isTrial}
        />
      ),
    },
    {
      title: 'Máy',
      key: 'devices',
      render: (_, item) => `${item.activeDevices}/${item.maxDevices}`,
    },
    {
      title: 'Đăng nhập cuối',
      ...sortable('lastLoginAt'),
      render: (_, item) => <DateTimeText value={item.lastLoginAt} />,
    },
    ...(isAdmin
      ? ([
          {
            title: 'Người tạo',
            key: 'createdBy',
            render: (_, item) => item.createdBy?.fullName ?? EMPTY,
          },
          {
            title: 'Người phụ trách',
            key: 'owner',
            render: (_, item) => item.owner?.fullName ?? EMPTY,
          },
        ] satisfies TableColumnsType<CustomerListItem>)
      : []),
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={4}>
          <Link to={`/customers/${item.id}`}>Xem</Link>
          <CustomerActions customer={item} placement="row" />
        </Space>
      ),
    },
  ];

  const filtered = hasFilters(filters);

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Khách hàng
        </Title>
        <Button type="primary" onClick={openCreate}>
          {CREATE_BUTTON}
        </Button>
      </Flex>
      <Flex wrap gap={12} style={{ marginBottom: 16 }}>
        <Input.Search
          aria-label="Tìm khách"
          allowClear
          maxLength={CUSTOMER_SEARCH_MAX_LENGTH}
          placeholder={SEARCH_PLACEHOLDER}
          onSearch={(value) => updateFilters({ q: value.trim() || undefined })}
          style={{ width: 300 }}
        />
        <Select
          aria-label="Trạng thái"
          allowClear
          placeholder="Trạng thái"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(status?: CustomerStatusFilter) => updateFilters({ status })}
          style={{ width: 180 }}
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
          <OwnerSelect
            me={me}
            value={filters.ownerId}
            onChange={(ownerId) => updateFilters({ ownerId })}
          />
        )}
        <RangePicker
          aria-label="Hết hạn"
          format={DATE_FORMAT}
          placeholder={['Hết hạn từ', 'Hết hạn đến']}
          value={filters.expires}
          onChange={(expires) => updateFilters({ expires })}
        />
      </Flex>
      <Segmented<QuickFilter>
        value={filters.status ?? ALL}
        onChange={(value) => updateFilters({ status: value === ALL ? undefined : value })}
        options={QUICK_FILTERS.map((filter) => ({
          value: filter,
          label: quickFilterLabel(filter, customers.data?.counts),
        }))}
        style={{ marginBottom: 16 }}
      />
      {customers.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(customers.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {isAdmin && selectedRows.length > 0 && (
        <Flex align="center" gap={12} style={{ marginBottom: 16 }}>
          <Text>{`Đã chọn ${selectedRows.length} khách`}</Text>
          <Button onClick={() => setTransferOpen(true)}>Chuyển người phụ trách</Button>
        </Flex>
      )}
      {customers.isPending && <Skeleton active title={false} paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng. */}
      {customers.data && (
        <Table<CustomerListItem>
          rowKey="id"
          columns={columns}
          dataSource={customers.data.items}
          loading={customers.isFetching}
          scroll={{ x: 'max-content' }}
          onChange={onTableChange}
          rowSelection={
            isAdmin
              ? {
                  selectedRowKeys: selectedIds,
                  onChange: (keys) => setSelectedIds(keys.map(String)),
                }
              : undefined
          }
          locale={{
            emptyText: filtered ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={NO_MATCH_TEXT} />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT}>
                <Button type="primary" onClick={openCreate}>
                  {CREATE_BUTTON}
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total: customers.data.total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} khách`,
          }}
        />
      )}
      <CustomerCreateDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      {transferOpen && (
        <CustomerTransferModal
          customers={selectedRows}
          onClose={() => setTransferOpen(false)}
          onTransferred={clearSelection}
        />
      )}
    </>
  );
}
