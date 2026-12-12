import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  HourglassOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import type { NotificationType } from '@license-system/shared';
import type { ReactNode } from 'react';

/** Icon theo loại thông báo, dùng chung cho chuông, toast và trang Tất cả thông báo (UX 3.11). */
export function notificationTypeIcon(type: NotificationType): ReactNode {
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
