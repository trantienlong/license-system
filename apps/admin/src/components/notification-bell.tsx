import {
  BellOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  HourglassOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import type { NotificationItem, NotificationType } from '@license-system/shared';
import { App, Badge, Button, Dropdown, Empty, Spin, theme, Typography } from 'antd';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  useLatestNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useUnreadCount,
} from '../api/notifications';
import { useSocket } from '../hooks/use-socket';
import { formatRelativeTime } from '../utils/vn-time';

const { Text } = Typography;

/** Rộng của dropdown chuông (UX 3.11). */
export const NOTIFICATION_DROPDOWN_WIDTH = 360;
/** Toast tự đóng sau 8 giây (UX 3.11). */
export const NOTIFICATION_TOAST_SECONDS = 8;
export const ALL_NOTIFICATIONS_PATH = '/notifications';

/** Icon theo loại thông báo. */
function typeIcon(type: NotificationType): ReactNode {
  switch (type) {
    case 'EXPIRING_SOON':
      return <ClockCircleOutlined />;
    case 'EXPIRED':
      return <ExclamationCircleOutlined />;
    case 'ORDER_COMPLETED_BY_STAFF':
      return <CheckCircleOutlined />;
    case 'ORDER_PENDING_LONG':
      return <HourglassOutlined />;
    case 'SYSTEM':
      return <InfoCircleOutlined />;
  }
}

interface NotificationRowProps {
  item: NotificationItem;
  onOpen(item: NotificationItem): void;
}

/** Một mục của dropdown: icon, tiêu đề, nội dung, thời gian tương đối; chưa đọc thì nền nhạt. */
function NotificationRow({ item, onOpen }: NotificationRowProps) {
  const { token } = theme.useToken();
  const unread = item.readAt === null;
  return (
    <button
      type="button"
      data-notification-id={item.id}
      onClick={() => onOpen(item)}
      style={{
        display: 'flex',
        gap: 12,
        width: '100%',
        padding: '12px 16px',
        border: 'none',
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
        backgroundColor: unread ? token.colorPrimaryBg : 'transparent',
        textAlign: 'left',
        cursor: 'pointer',
        font: 'inherit',
      }}
    >
      <span style={{ fontSize: 18, color: token.colorPrimary, lineHeight: '22px' }}>
        {typeIcon(item.type)}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <Text strong={unread}>{item.title}</Text>
        <Text type="secondary">{item.body}</Text>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {formatRelativeTime(item.createdAt)}
        </Text>
      </span>
    </button>
  );
}

/**
 * Chuông thông báo trên header (Story 5.2, UX 3.11): badge số chưa đọc, dropdown 10 thông báo mới
 * nhất, toast khi có thông báo mới qua socket. Bấm một mục hoặc toast: đánh dấu đã đọc và mở chi tiết
 * khách (thông báo không gắn khách thì chỉ đánh dấu). Socket sống cùng chuông (trong `AdminLayout`).
 */
export function NotificationBell() {
  const navigate = useNavigate();
  const { notification } = App.useApp();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount().data?.unread ?? 0;
  const latest = useLatestNotifications(open);
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const openItem = (item: NotificationItem) => {
    setOpen(false);
    if (item.readAt === null) {
      markRead.mutate(item.id);
    }
    if (item.customerId !== null) {
      navigate(`/customers/${item.customerId}`);
    }
  };

  useSocket({
    onNew: (item) => {
      const key = `notification-${item.id}`;
      notification.open({
        key,
        title: item.title,
        description: item.body,
        icon: <span style={{ color: token.colorPrimary }}>{typeIcon(item.type)}</span>,
        placement: 'topRight',
        duration: NOTIFICATION_TOAST_SECONDS,
        onClick: () => {
          notification.destroy(key);
          openItem(item);
        },
        style: { cursor: 'pointer' },
      });
    },
  });

  const items = latest.data?.items ?? [];
  let content: ReactNode;
  if (latest.isPending) {
    content = (
      <div style={{ padding: 24, textAlign: 'center' }}>
        <Spin />
      </div>
    );
  } else if (latest.isError) {
    content = (
      <div style={{ padding: 16 }}>
        <Text type="danger">Không tải được thông báo.</Text>
      </div>
    );
  } else if (items.length === 0) {
    content = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thông báo nào" />;
  } else {
    content = items.map((item) => <NotificationRow key={item.id} item={item} onOpen={openItem} />);
  }

  const panel = (
    <div
      role="dialog"
      aria-label="Thông báo"
      style={{
        width: NOTIFICATION_DROPDOWN_WIDTH,
        background: token.colorBgElevated,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowSecondary,
        overflow: 'hidden',
      }}
    >
      <div
        style={{ padding: '12px 16px', borderBottom: `1px solid ${token.colorBorderSecondary}` }}
      >
        <Text strong>Thông báo</Text>
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto' }}>{content}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px' }}>
        <Button
          type="link"
          disabled={unread === 0}
          loading={markAllRead.isPending}
          onClick={() => markAllRead.mutate()}
        >
          Đọc tất cả
        </Button>
        <Button
          type="link"
          onClick={() => {
            setOpen(false);
            navigate(ALL_NOTIFICATIONS_PATH);
          }}
        >
          Xem tất cả
        </Button>
      </div>
    </div>
  );

  return (
    <Dropdown
      trigger={['click']}
      open={open}
      onOpenChange={setOpen}
      placement="bottomRight"
      popupRender={() => panel}
    >
      <Button type="text" aria-label="Thông báo">
        <Badge count={unread} size="small" offset={[4, -2]}>
          <BellOutlined style={{ fontSize: 18 }} />
        </Badge>
      </Button>
    </Dropdown>
  );
}
