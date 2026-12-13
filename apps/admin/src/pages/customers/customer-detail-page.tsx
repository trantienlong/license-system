import { AdminRole, CustomerStatus, ErrorCode, type CustomerDetail } from '@license-system/shared';
import {
  Alert,
  Button,
  Descriptions,
  Empty,
  Flex,
  Result,
  Skeleton,
  Space,
  Tabs,
  Typography,
  type DescriptionsProps,
  type TabsProps,
} from 'antd';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCustomer } from '../../api/customers';
import { DateTimeText } from '../../components/date-time-text';
import { StatusTag } from '../../components/status-tag';
import { useMe } from '../../hooks/use-me';
import { useWarnDays } from '../../hooks/use-warn-days';
import { apiErrorCode, apiErrorMessage } from '../../utils/api-error';
import { formatVnDate } from '../../utils/vn-time';
import { CustomerActions } from './customer-actions';
import { CustomerAuditTab } from './customer-audit-tab';
import { CustomerDevicesTab } from './customer-devices-tab';
import { CustomerEditDrawer } from './customer-edit-drawer';
import { CustomerOrdersTab } from './customer-orders-tab';
import { CustomerSessionsTab } from './customer-sessions-tab';
import { CustomerUsageTab } from './customer-usage-tab';
import { RENEW_TITLE, RenewModal } from './renew-modal';

const { Title, Text } = Typography;

const EMPTY = '—';
const NOT_FOUND_TEXT = 'Không tìm thấy khách hàng.';
const PLACEHOLDER_TEXT = 'Nội dung tab này sẽ có ở bản cập nhật sau.';
const INFO_TAB = 'info';
const ORDERS_TAB = 'orders';
const DEVICES_TAB = 'devices';
const SESSIONS_TAB = 'sessions';
const USAGE_TAB = 'usage';
const AUDIT_TAB = 'audit';
/** Tham số URL giữ tab đang mở (`?tab=usage`), để trang khác mở thẳng một tab (Story 6.5, 6.7). */
const TAB_PARAM = 'tab';

/**
 * Tab khung theo thứ tự UX 3.5, giữa Phiên đăng nhập và Sử dụng: Lịch sử đăng nhập (6.6) mới có
 * khung, chưa gọi API.
 */
const PLACEHOLDER_TABS = [{ key: 'logins', label: 'Lịch sử đăng nhập' }] as const;

/** Khóa của mọi tab theo thứ tự hiển thị. */
const TAB_KEYS: readonly string[] = [
  INFO_TAB,
  ORDERS_TAB,
  DEVICES_TAB,
  SESSIONS_TAB,
  ...PLACEHOLDER_TABS.map(({ key }) => key),
  USAGE_TAB,
  AUDIT_TAB,
];

/** Tab của `?tab=`: khóa lạ hoặc không có thì Thông tin. */
function tabFromParam(value: string | null): string {
  return value !== null && TAB_KEYS.includes(value) ? value : INFO_TAB;
}

/** "Hết hạn dd/mm/yyyy · còn N ngày" (hoặc hết hạn hôm nay, quá hạn N ngày, chưa kích hoạt). */
function expiryText(customer: Pick<CustomerDetail, 'expiresAt' | 'daysLeft'>): string {
  if (customer.expiresAt === null || customer.daysLeft === null) {
    return 'Chưa kích hoạt';
  }
  const date = `Hết hạn ${formatVnDate(customer.expiresAt)}`;
  if (customer.daysLeft > 0) {
    return `${date} · còn ${customer.daysLeft} ngày`;
  }
  if (customer.daysLeft === 0) {
    return `${date} · hết hạn hôm nay`;
  }
  return `${date} · quá hạn ${-customer.daysLeft} ngày`;
}

function orEmpty(value: string | null | undefined): string {
  return value === null || value === undefined || value === '' ? EMPTY : value;
}

function infoItems(customer: CustomerDetail, isAdmin: boolean): DescriptionsProps['items'] {
  return [
    { key: 'code', label: 'Mã', children: customer.code },
    { key: 'fullName', label: 'Họ tên', children: customer.fullName },
    { key: 'username', label: 'Username', children: customer.username },
    { key: 'phone', label: 'Số điện thoại', children: orEmpty(customer.phone) },
    { key: 'email', label: 'Email', children: orEmpty(customer.email) },
    {
      key: 'note',
      label: 'Ghi chú',
      children: <span style={{ whiteSpace: 'pre-wrap' }}>{orEmpty(customer.note)}</span>,
    },
    { key: 'maxDevices', label: 'Số máy tối đa', children: customer.maxDevices },
    { key: 'activeDevices', label: 'Máy đang dùng', children: customer.activeDevices },
    { key: 'plan', label: 'Gói', children: orEmpty(customer.plan?.name) },
    ...(isAdmin
      ? [
          { key: 'createdBy', label: 'Người tạo', children: orEmpty(customer.createdBy?.fullName) },
          { key: 'owner', label: 'Người phụ trách', children: orEmpty(customer.owner?.fullName) },
        ]
      : []),
    { key: 'createdAt', label: 'Ngày tạo', children: <DateTimeText value={customer.createdAt} /> },
    {
      key: 'firstActivatedAt',
      label: 'Ngày kích hoạt đầu tiên',
      children: <DateTimeText value={customer.firstActivatedAt} />,
    },
    {
      key: 'lastLoginAt',
      label: 'Đăng nhập cuối',
      children: <DateTimeText value={customer.lastLoginAt} />,
    },
  ];
}

interface CustomerViewProps {
  customer: CustomerDetail;
}

/** Trang chi tiết khi đã có dữ liệu: đầu trang, thao tác và các tab. */
function CustomerView({ customer }: CustomerViewProps) {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const warnDays = useWarnDays();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = tabFromParam(searchParams.get(TAB_PARAM));
  // Đổi tab ghi `?tab=<key>` (thay mục lịch sử hiện tại, không thêm mục mới), giữ các tham số khác.
  const setTab = (key: string) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(TAB_PARAM, key);
        return next;
      },
      { replace: true },
    );
  const [editOpen, setEditOpen] = useState(false);
  const [renewOpen, setRenewOpen] = useState(false);

  const tabs: TabsProps['items'] = [
    {
      key: INFO_TAB,
      label: 'Thông tin',
      children: (
        <Descriptions
          bordered
          column={{ xs: 1, sm: 1, md: 1, lg: 2, xl: 2, xxl: 2 }}
          items={infoItems(customer, isAdmin)}
          extra={<Button onClick={() => setEditOpen(true)}>Sửa thông tin</Button>}
        />
      ),
    },
    {
      key: ORDERS_TAB,
      label: 'Giao dịch',
      // Chỉ gọi API lịch sử giao dịch khi tab được chọn.
      children: tab === ORDERS_TAB ? <CustomerOrdersTab customerId={customer.id} /> : null,
    },
    {
      key: DEVICES_TAB,
      label: 'Thiết bị',
      // Chỉ gọi API thiết bị khi tab được chọn (Story 3.7).
      children: tab === DEVICES_TAB ? <CustomerDevicesTab customer={customer} /> : null,
    },
    {
      key: SESSIONS_TAB,
      label: 'Phiên đăng nhập',
      // Chỉ gọi API phiên khi tab được chọn (Story 3.7).
      children: tab === SESSIONS_TAB ? <CustomerSessionsTab customerId={customer.id} /> : null,
    },
    ...PLACEHOLDER_TABS.map(({ key, label }) => ({
      key,
      label,
      children: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={PLACEHOLDER_TEXT} />,
    })),
    {
      key: USAGE_TAB,
      label: 'Sử dụng',
      // Chỉ gọi API sử dụng khi tab được chọn (Story 6.5).
      children: tab === USAGE_TAB ? <CustomerUsageTab customerId={customer.id} /> : null,
    },
    {
      key: AUDIT_TAB,
      label: 'Nhật ký',
      // Chỉ gọi API nhật ký khi tab được chọn.
      children: tab === AUDIT_TAB ? <CustomerAuditTab customerId={customer.id} /> : null,
    },
  ];

  return (
    <>
      <Flex justify="space-between" align="flex-start" wrap gap={16} style={{ marginBottom: 16 }}>
        <Flex vertical gap={4}>
          <Space align="center" wrap>
            <Title level={3} style={{ margin: 0 }}>
              {customer.fullName}
            </Title>
            <Text type="secondary">{customer.code}</Text>
            <StatusTag
              status={customer.status}
              daysLeft={customer.daysLeft}
              warnDays={warnDays}
              isTrial={customer.isTrial}
            />
          </Space>
          <Text>{expiryText(customer)}</Text>
        </Flex>
        <Space wrap>
          <Button type="primary" onClick={() => setRenewOpen(true)}>
            {RENEW_TITLE}
          </Button>
          <CustomerActions customer={customer} placement="header" />
        </Space>
      </Flex>
      {customer.status === CustomerStatus.LOCKED && (
        <Alert
          type="warning"
          showIcon
          title={`Đang bị khóa. Lý do: ${orEmpty(customer.lockedReason)}`}
          style={{ marginBottom: 16 }}
        />
      )}
      <Tabs activeKey={tab} onChange={setTab} items={tabs} />
      <CustomerEditDrawer open={editOpen} customer={customer} onClose={() => setEditOpen(false)} />
      <RenewModal customer={customer} open={renewOpen} onClose={() => setRenewOpen(false)} />
    </>
  );
}

/**
 * Trang Chi tiết khách `/customers/:id` (UX 3.5, FR-24 đến FR-27). Khách ngoài phạm vi, đã xóa hoặc
 * không tồn tại: API trả 404, trang báo không tìm thấy. Nút [Gia hạn] ở đầu trang (Story 2.9) mở
 * RenewModal, cạnh `CustomerActions`. Tab đang mở nằm trên URL (`?tab=usage`, Story 6.5): trang khác
 * mở thẳng được một tab; khóa lạ hoặc không có thì mở Thông tin.
 */
export function CustomerDetailPage() {
  const { id = '' } = useParams();
  const customer = useCustomer(id);
  const navigate = useNavigate();

  if (customer.isPending) {
    return <Skeleton active paragraph={{ rows: 10 }} />;
  }
  if (apiErrorCode(customer.error) === ErrorCode.NOT_FOUND) {
    return (
      <Result
        status="404"
        title={NOT_FOUND_TEXT}
        extra={
          <Button type="primary" onClick={() => navigate('/customers')}>
            Về danh sách khách
          </Button>
        }
      />
    );
  }
  if (!customer.data) {
    return <Alert type="error" showIcon title={apiErrorMessage(customer.error)} />;
  }
  return <CustomerView customer={customer.data} />;
}
