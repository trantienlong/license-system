import {
  DEFAULT_PAGE_SIZE,
  NOTIFICATION_TYPE_LABELS,
  type NotificationItem,
  type NotificationListQueryInput,
  type NotificationType,
} from '@license-system/shared';
import {
  Alert,
  Button,
  Empty,
  Flex,
  Segmented,
  Select,
  Skeleton,
  Table,
  theme,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import {
  useMarkAllNotificationsRead,
  useNotifications,
  useUnreadCount,
} from '../../api/notifications';
import { notificationTypeIcon } from '../../components/notification-type-icon';
import { useOpenNotification } from '../../hooks/use-open-notification';
import { apiErrorMessage } from '../../utils/api-error';
import { formatRelativeTime } from '../../utils/vn-time';

const { Title, Text } = Typography;

const EMPTY = '—';
const EMPTY_TEXT = 'Chưa có thông báo nào';
const NO_MATCH_TEXT = 'Không có thông báo nào khớp bộ lọc.';

/** Segmented đã đọc / chưa đọc: giá trị gửi ở tham số `read` (vắng = Tất cả). */
type ReadFilter = 'ALL' | 'UNREAD' | 'READ';
const READ_FILTER_OPTIONS: { value: ReadFilter; label: string }[] = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'UNREAD', label: 'Chưa đọc' },
  { value: 'READ', label: 'Đã đọc' },
];
const READ_PARAMS: Readonly<Record<ReadFilter, NotificationListQueryInput['read']>> = {
  ALL: undefined,
  UNREAD: 'false',
  READ: 'true',
};

const TYPE_OPTIONS = (Object.keys(NOTIFICATION_TYPE_LABELS) as NotificationType[]).map((type) => ({
  value: type,
  label: NOTIFICATION_TYPE_LABELS[type],
}));

/** Icon của loại, đọc được bằng nhãn tiếng Việt của loại. */
function TypeIcon({ type }: { type: NotificationType }) {
  const { token } = theme.useToken();
  const label = NOTIFICATION_TYPE_LABELS[type];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={{ fontSize: 18, color: token.colorPrimary }}
    >
      {notificationTypeIcon(type)}
    </span>
  );
}

const COLUMNS: TableColumnsType<NotificationItem> = [
  {
    title: 'Loại',
    key: 'type',
    width: 64,
    align: 'center',
    render: (_, item) => <TypeIcon type={item.type} />,
  },
  {
    title: 'Nội dung',
    key: 'content',
    render: (_, item) => (
      <Flex vertical gap={2}>
        <Text strong={item.readAt === null}>{item.title}</Text>
        <Text type="secondary">{item.body}</Text>
      </Flex>
    ),
  },
  {
    title: 'Khách',
    key: 'customer',
    render: (_, item) =>
      item.customer ? `${item.customer.fullName} (${item.customer.code})` : EMPTY,
  },
  {
    title: 'Thời gian',
    key: 'createdAt',
    width: 160,
    render: (_, item) => formatRelativeTime(item.createdAt),
  },
];

/**
 * Trang Tất cả thông báo (Story 5.3, FR-95; UX 3.11), mở từ [Xem tất cả] của chuông: thông báo của
 * chính mình, mới nhất trước, lọc theo loại và đã đọc / chưa đọc, 20 dòng mỗi trang. Đổi bộ lọc thì
 * về trang 1. Bấm một dòng như bấm một mục của chuông: đánh dấu đã đọc và mở chi tiết khách.
 */
export function NotificationsPage() {
  const [type, setType] = useState<NotificationType | undefined>();
  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [page, setPage] = useState(1);
  const notifications = useNotifications({
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    type,
    read: READ_PARAMS[readFilter],
  });
  const unread = useUnreadCount().data?.unread ?? 0;
  const markAllRead = useMarkAllNotificationsRead();
  const openNotification = useOpenNotification();
  const filtered = type !== undefined || readFilter !== 'ALL';

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Tất cả thông báo
        </Title>
        <Button
          disabled={unread === 0}
          loading={markAllRead.isPending}
          onClick={() => markAllRead.mutate()}
        >
          Đọc tất cả
        </Button>
      </Flex>
      <Flex wrap gap={12} style={{ marginBottom: 16 }}>
        <Select
          aria-label="Loại"
          allowClear
          placeholder="Loại"
          options={TYPE_OPTIONS}
          value={type}
          onChange={(value?: NotificationType) => {
            setType(value);
            setPage(1);
          }}
          style={{ width: 240 }}
        />
        <Segmented<ReadFilter>
          value={readFilter}
          options={READ_FILTER_OPTIONS}
          onChange={(value) => {
            setReadFilter(value);
            setPage(1);
          }}
        />
      </Flex>
      {notifications.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(notifications.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {notifications.isPending && <Skeleton active title={false} paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng. */}
      {notifications.data && (
        <Table<NotificationItem>
          rowKey="id"
          columns={COLUMNS}
          dataSource={notifications.data.items}
          loading={notifications.isFetching}
          onRow={(item) => ({
            onClick: () => openNotification(item),
            style: { cursor: 'pointer' },
          })}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={filtered ? NO_MATCH_TEXT : EMPTY_TEXT}
              />
            ),
          }}
          pagination={{
            current: page,
            pageSize: DEFAULT_PAGE_SIZE,
            total: notifications.data.total,
            showSizeChanger: false,
            showTotal: (total) => `${total} thông báo`,
            onChange: setPage,
          }}
        />
      )}
    </>
  );
}
