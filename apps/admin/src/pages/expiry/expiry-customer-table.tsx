import { AdminRole, type CustomerListItem, type Paginated } from '@license-system/shared';
import { Button, Empty, Flex, Space, Table, Typography, type TableColumnsType } from 'antd';
import { Link } from 'react-router';
import { DaysLeftTag } from '../../components/days-left-tag';
import { StatusTag } from '../../components/status-tag';
import { useMe } from '../../hooks/use-me';
import { useWarnDays } from '../../hooks/use-warn-days';
import { formatVnDate } from '../../utils/vn-time';

const { Text } = Typography;

const EMPTY = '—';
const EMPTY_TEXT = 'Không có khách nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export interface ExpiryCustomerTableProps {
  /** Trang đang hiện; chưa có thì bảng rỗng. */
  data: Paginated<CustomerListItem> | undefined;
  loading: boolean;
  page: number;
  pageSize: number;
  onPageChange: (page: number, pageSize: number) => void;
  /** Bấm [Gia hạn] của một dòng. */
  onRenew: (customerId: string) => void;
}

/**
 * Bảng khách của Lịch hết hạn (Story 6.4), dùng cho các tab và danh sách theo ngày của chế độ Lịch:
 * Mã · Họ tên / username · Gói · Hết hạn (ngày VN và số ngày còn lại) · Trạng thái · Người phụ trách
 * (chỉ ADMIN) · Thao tác ([Gia hạn] mở `RenewModal`, "Xem" mở trang chi tiết). Phân trang ở server.
 */
export function ExpiryCustomerTable({
  data,
  loading,
  page,
  pageSize,
  onPageChange,
  onRenew,
}: ExpiryCustomerTableProps) {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const warnDays = useWarnDays();

  const columns: TableColumnsType<CustomerListItem> = [
    { title: 'Mã', dataIndex: 'code', key: 'code' },
    {
      title: 'Họ tên / username',
      key: 'fullName',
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
      key: 'expiresAt',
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
    ...(isAdmin
      ? ([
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
        <Space size={8}>
          <Button size="small" onClick={() => onRenew(item.id)}>
            Gia hạn
          </Button>
          <Link to={`/customers/${item.id}`}>Xem</Link>
        </Space>
      ),
    },
  ];

  return (
    <Table<CustomerListItem>
      rowKey="id"
      columns={columns}
      dataSource={data?.items ?? []}
      loading={loading}
      scroll={{ x: 'max-content' }}
      locale={{
        emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
      }}
      pagination={{
        current: page,
        pageSize,
        total: data?.total ?? 0,
        showSizeChanger: true,
        pageSizeOptions: PAGE_SIZE_OPTIONS,
        showTotal: (total) => `${total} khách`,
        onChange: (nextPage, nextPageSize) =>
          // Đổi số dòng mỗi trang thì về trang 1.
          onPageChange(nextPageSize === pageSize ? nextPage : 1, nextPageSize),
      }}
    />
  );
}
