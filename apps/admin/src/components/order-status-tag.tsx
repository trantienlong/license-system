import { ORDER_STATUS_LABELS, type OrderStatus } from '@license-system/shared';
import { Tag } from 'antd';

/** Màu preset của antd `Tag` theo trạng thái đơn: chờ vàng, hoàn tất xanh, đã hủy xám, void đỏ. */
const ORDER_STATUS_COLORS: Readonly<Record<OrderStatus, string>> = {
  PENDING: 'gold',
  COMPLETED: 'green',
  CANCELLED: 'default',
  VOIDED: 'red',
};

export interface OrderStatusTagProps {
  status: OrderStatus;
}

/** Tag trạng thái đơn (bảng Giao dịch của khách, trang Đơn hàng). */
export function OrderStatusTag({ status }: OrderStatusTagProps) {
  return <Tag color={ORDER_STATUS_COLORS[status]}>{ORDER_STATUS_LABELS[status]}</Tag>;
}
