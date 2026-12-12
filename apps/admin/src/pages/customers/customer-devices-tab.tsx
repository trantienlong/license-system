import type { CustomerDetail, CustomerDeviceItem } from '@license-system/shared';
import {
  Alert,
  App,
  Button,
  Empty,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useCustomerDevices, useRevokeCustomerDevice } from '../../api/customer-devices';
import { DateTimeText } from '../../components/date-time-text';
import { apiErrorMessage } from '../../utils/api-error';

const { Text } = Typography;

const EMPTY = '—';
const EMPTY_TEXT = 'Khách chưa đăng nhập trên máy nào.';
const REVOKE_LABEL = 'Gỡ máy';
const REVOKE_CONTENT =
  'Phần mềm trên máy này bị đăng xuất và khách được dùng một máy khác thay thế.';

export interface CustomerDevicesTabProps {
  customer: Pick<CustomerDetail, 'id' | 'maxDevices'>;
}

/**
 * Tab Thiết bị của chi tiết khách (Story 3.7, FR-24, FR-65, UX 3.5): mọi máy của khách, máy đang
 * dùng trước; số máy đang dùng / tối đa; [Gỡ máy] (có xác nhận) chỉ ở máy đang dùng. Gỡ xong thì
 * mọi query khách tải lại (bảng, số máy, chi tiết, danh sách, nhật ký). Chỉ render khi tab được chọn.
 */
export function CustomerDevicesTab({ customer }: CustomerDevicesTabProps) {
  const { message, modal } = App.useApp();
  const devices = useCustomerDevices(customer.id);
  const revoke = useRevokeCustomerDevice();

  if (devices.isPending) {
    return <Skeleton active title={false} paragraph={{ rows: 4 }} />;
  }
  if (!devices.data) {
    return <Alert type="error" showIcon title={apiErrorMessage(devices.error)} />;
  }

  const confirmRevoke = (device: CustomerDeviceItem) => {
    modal.confirm({
      title: `Gỡ máy ${device.name}?`,
      content: REVOKE_CONTENT,
      okText: REVOKE_LABEL,
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () =>
        revoke.mutateAsync({ customerId: customer.id, deviceId: device.id }).then(
          () => void message.success('Đã gỡ máy.'),
          (err: unknown) => void message.error(apiErrorMessage(err)),
        ),
    });
  };

  const columns: TableColumnsType<CustomerDeviceItem> = [
    { key: 'name', title: 'Tên máy', dataIndex: 'name' },
    {
      key: 'os',
      title: 'Hệ điều hành',
      dataIndex: 'os',
      render: (os: string | null) => os ?? EMPTY,
    },
    {
      key: 'firstSeenAt',
      title: 'Lần đầu',
      dataIndex: 'firstSeenAt',
      render: (value: string) => <DateTimeText value={value} />,
    },
    {
      key: 'lastSeenAt',
      title: 'Lần cuối',
      dataIndex: 'lastSeenAt',
      render: (value: string) => <DateTimeText value={value} />,
    },
    {
      key: 'status',
      title: 'Trạng thái',
      render: (_value, device) =>
        device.revokedAt === null ? (
          <Tag color="green">Đang dùng</Tag>
        ) : (
          <Space size={4} wrap>
            <Tag color="default">Đã gỡ</Tag>
            <Text type="secondary">
              <DateTimeText value={device.revokedAt} />
            </Text>
          </Space>
        ),
    },
    {
      key: 'actions',
      title: 'Thao tác',
      render: (_value, device) =>
        device.revokedAt === null ? (
          <Button type="link" danger onClick={() => confirmRevoke(device)}>
            {REVOKE_LABEL}
          </Button>
        ) : null,
    },
  ];

  const active = devices.data.filter((device) => device.revokedAt === null).length;

  return (
    <>
      {devices.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(devices.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Text style={{ display: 'block', marginBottom: 16 }}>
        {`Máy đang dùng: ${active} / ${customer.maxDevices}`}
      </Text>
      <Table<CustomerDeviceItem>
        rowKey="id"
        columns={columns}
        dataSource={devices.data}
        loading={devices.isFetching}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
        }}
      />
    </>
  );
}
