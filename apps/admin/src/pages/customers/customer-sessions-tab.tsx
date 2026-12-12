import type { CustomerSessionItem } from '@license-system/shared';
import { Alert, App, Button, Empty, Skeleton, Table, type TableColumnsType } from 'antd';
import { useCustomerSessions, useRevokeCustomerSession } from '../../api/customer-devices';
import { DateTimeText } from '../../components/date-time-text';
import { apiErrorMessage } from '../../utils/api-error';

const EMPTY = '—';
const EMPTY_TEXT = 'Khách không có phiên nào đang mở.';
const REVOKE_LABEL = 'Đá phiên';
const REVOKE_CONTENT = 'Phần mềm trên máy này bị đăng xuất. Khách đăng nhập lại được.';

export interface CustomerSessionsTabProps {
  customerId: string;
}

/**
 * Tab Phiên đăng nhập của chi tiết khách (Story 3.7, FR-65, UX 3.5): các phiên phần mềm đang mở
 * (IP, máy, bắt đầu, heartbeat cuối) và [Đá phiên] có xác nhận. Đá xong thì mọi query khách tải lại
 * (phiên biến khỏi bảng). Lịch sử phiên thuộc tab Lịch sử đăng nhập. Chỉ render khi tab được chọn.
 */
export function CustomerSessionsTab({ customerId }: CustomerSessionsTabProps) {
  const { message, modal } = App.useApp();
  const sessions = useCustomerSessions(customerId);
  const revoke = useRevokeCustomerSession();

  if (sessions.isPending) {
    return <Skeleton active title={false} paragraph={{ rows: 4 }} />;
  }
  if (!sessions.data) {
    return <Alert type="error" showIcon title={apiErrorMessage(sessions.error)} />;
  }

  const confirmRevoke = (session: CustomerSessionItem) => {
    modal.confirm({
      title: `Đá phiên trên máy ${session.deviceName}?`,
      content: REVOKE_CONTENT,
      okText: REVOKE_LABEL,
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () =>
        revoke.mutateAsync({ customerId, sessionId: session.id }).then(
          () => void message.success('Đã đá phiên.'),
          (err: unknown) => void message.error(apiErrorMessage(err)),
        ),
    });
  };

  const columns: TableColumnsType<CustomerSessionItem> = [
    {
      key: 'ip',
      title: 'IP',
      dataIndex: 'ip',
      render: (ip: string | null) => ip ?? EMPTY,
    },
    { key: 'deviceName', title: 'Máy', dataIndex: 'deviceName' },
    {
      key: 'startedAt',
      title: 'Bắt đầu',
      dataIndex: 'startedAt',
      render: (value: string) => <DateTimeText value={value} />,
    },
    {
      key: 'lastHeartbeatAt',
      title: 'Heartbeat cuối',
      dataIndex: 'lastHeartbeatAt',
      render: (value: string) => <DateTimeText value={value} />,
    },
    {
      key: 'actions',
      title: 'Thao tác',
      render: (_value, session) => (
        <Button type="link" danger onClick={() => confirmRevoke(session)}>
          {REVOKE_LABEL}
        </Button>
      ),
    },
  ];

  return (
    <>
      {sessions.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(sessions.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Table<CustomerSessionItem>
        rowKey="id"
        columns={columns}
        dataSource={sessions.data}
        loading={sessions.isFetching}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
        }}
      />
    </>
  );
}
