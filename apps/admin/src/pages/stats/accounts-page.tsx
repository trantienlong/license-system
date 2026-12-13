import {
  AdminRole,
  DEFAULT_ACCOUNT_SORT,
  DEFAULT_PAGE_SIZE,
  formatHours,
  type AccountSort,
  type AccountSortField,
  type AccountStatsItem,
  type AccountStatsQueryInput,
} from '@license-system/shared';
import {
  Alert,
  Empty,
  Flex,
  Skeleton,
  Table,
  Typography,
  type TableColumnType,
  type TableColumnsType,
  type TableProps,
} from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAccountStats } from '../../api/account-stats';
import { DateTimeText } from '../../components/date-time-text';
import { ExportButton } from '../../components/export-button';
import { Money } from '../../components/money';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { formatVnDate } from '../../utils/vn-time';

const { Title } = Typography;

const EMPTY = '—';
const EMPTY_TEXT = 'Chưa có khách nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** Ngày theo giờ VN, "—" khi chưa có. */
function dateText(value: string | null): string {
  return value === null ? EMPTY : formatVnDate(value);
}

/** Thông điệp lỗi: lỗi tham số thì câu của trường đầu tiên, còn lại theo mã. */
function errorText(err: unknown): string {
  return apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err);
}

/**
 * Trang Tài khoản `/stats/accounts` (Story 6.7, FR-103, UX 3.10): mỗi khách trong phạm vi một dòng
 * với tổng đã trả, số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối
 * online, cộng dồn từ trước tới nay (không có khoảng thời gian). Sắp xếp mọi cột và phân trang ở
 * server; bỏ sắp xếp thì về theo mã tăng dần. ADMIN có ô Nhân viên (người phụ trách); STAFF luôn chỉ
 * thấy khách của mình. Đổi cách sắp xếp hoặc nhân viên thì về trang 1. Bấm một dòng mở chi tiết khách
 * ở tab Sử dụng (Story 6.5). [Xuất Excel] tải mọi khách theo cách sắp xếp và nhân viên đang chọn.
 */
export function AccountsPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const navigate = useNavigate();
  const [staffId, setStaffId] = useState<string>();
  const [sort, setSort] = useState<AccountSort>(DEFAULT_ACCOUNT_SORT);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const params = {
    staffId: isAdmin ? staffId : undefined,
    sort,
  } satisfies AccountStatsQueryInput;
  const accounts = useAccountStats({ ...params, page, pageSize });

  const changeStaff = (value: string | undefined) => {
    setStaffId(value);
    setPage(1);
  };

  const sortOrderOf = (field: AccountSortField): TableColumnType<AccountStatsItem>['sortOrder'] => {
    if (sort === `${field}:asc`) return 'ascend';
    if (sort === `${field}:desc`) return 'descend';
    return null;
  };

  const sortable = (field: AccountSortField) => ({
    key: field,
    sorter: true,
    sortOrder: sortOrderOf(field),
  });

  const onTableChange: TableProps<AccountStatsItem>['onChange'] = (
    pagination,
    _filters,
    sorter,
    extra,
  ) => {
    if (extra.action === 'sort') {
      const current = Array.isArray(sorter) ? sorter[0] : sorter;
      const field = current?.columnKey;
      setSort(
        current?.order && typeof field === 'string'
          ? (`${field}:${current.order === 'ascend' ? 'asc' : 'desc'}` as AccountSort)
          : DEFAULT_ACCOUNT_SORT,
      );
      setPage(1);
      return;
    }
    if (extra.action === 'paginate') {
      const nextPageSize = pagination.pageSize ?? pageSize;
      setPage(nextPageSize === pageSize ? (pagination.current ?? 1) : 1);
      setPageSize(nextPageSize);
    }
  };

  const columns: TableColumnsType<AccountStatsItem> = [
    { title: 'Mã', dataIndex: 'code', ...sortable('code') },
    { title: 'Họ tên', dataIndex: 'fullName', ...sortable('fullName') },
    {
      title: 'Tổng đã trả',
      align: 'right',
      ...sortable('totalPaid'),
      render: (_, item) => <Money value={item.totalPaid} />,
    },
    { title: 'Số lần gia hạn', dataIndex: 'renewals', align: 'right', ...sortable('renewals') },
    {
      title: 'Kích hoạt đầu',
      ...sortable('firstActivatedAt'),
      render: (_, item) => dateText(item.firstActivatedAt),
    },
    { title: 'Hết hạn', ...sortable('expiresAt'), render: (_, item) => dateText(item.expiresAt) },
    {
      title: 'Tổng giờ dùng',
      align: 'right',
      ...sortable('usageMinutes'),
      render: (_, item) => formatHours(item.usageMinutes),
    },
    {
      title: 'Số lần đăng nhập',
      dataIndex: 'loginCount',
      align: 'right',
      ...sortable('loginCount'),
    },
    {
      title: 'Lần cuối online',
      ...sortable('lastSeenAt'),
      render: (_, item) => <DateTimeText value={item.lastSeenAt} />,
    },
  ];

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Tài khoản
        </Title>
        <ExportButton path="/stats/accounts" params={params} />
      </Flex>
      {isAdmin && me && (
        <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
          <StaffSelect me={me} label="Nhân viên" value={staffId} onChange={changeStaff} />
        </Flex>
      )}
      {accounts.error && (
        <Alert
          type="error"
          showIcon
          title={errorText(accounts.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {accounts.isPending && <Skeleton active paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {accounts.data && (
        <Table<AccountStatsItem>
          rowKey="customerId"
          columns={columns}
          dataSource={accounts.data.items}
          loading={accounts.isFetching}
          scroll={{ x: 'max-content' }}
          onChange={onTableChange}
          onRow={(row) => ({
            onClick: () => void navigate(`/customers/${row.customerId}?tab=usage`),
            style: { cursor: 'pointer' },
          })}
          locale={{
            emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
          }}
          pagination={{
            current: page,
            pageSize,
            total: accounts.data.total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} khách`,
          }}
        />
      )}
    </>
  );
}
