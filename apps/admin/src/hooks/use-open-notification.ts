import type { NotificationItem } from '@license-system/shared';
import { useNavigate } from 'react-router';
import { useMarkNotificationRead } from '../api/notifications';

/**
 * Mở một thông báo (chuông, toast, trang Tất cả thông báo): chưa đọc thì đánh dấu đã đọc, gắn khách
 * thì mở chi tiết khách. Thông báo không gắn khách chỉ được đánh dấu.
 */
export function useOpenNotification(): (item: NotificationItem) => void {
  const navigate = useNavigate();
  const markRead = useMarkNotificationRead();
  return (item) => {
    if (item.readAt === null) {
      markRead.mutate(item.id);
    }
    if (item.customerId !== null) {
      navigate(`/customers/${item.customerId}`);
    }
  };
}
