import { ORDER_TYPE_LABELS, type OrderListItem } from '@license-system/shared';
import { Flex, Typography, type TableColumnType, type TableColumnsType } from 'antd';
import { Link } from 'react-router';
import { termsLabel } from '../utils/payment-form';
import { formatVnDate, formatVnDateTime } from '../utils/vn-time';
import { DateTimeText } from './date-time-text';
import { Money } from './money';
import { OrderActions } from './order-actions';
import { OrderStatusTag } from './order-status-tag';

const { Text } = Typography;

const EMPTY = '—';

/** Cột của bảng đơn (tab Giao dịch của khách, trang Đơn hàng), theo khóa. */
export type OrderColumnKey =
  | 'createdAt'
  | 'transferCode'
  | 'customer'
  | 'type'
  | 'terms'
  | 'listPrice'
  | 'discountAmount'
  | 'amountReceived'
  | 'createdBy'
  | 'confirmedBy'
  | 'expiry'
  | 'receiptImage'
  | 'status'
  | 'actions';

/**
 * "Hạn trước → hạn sau" của đơn đã xác nhận (giờ VN); khách chưa kích hoạt trước đó thì "Chưa kích
 * hoạt". Đơn chưa từng xác nhận (chờ, đã hủy) chưa có hạn nào: "—".
 */
function expiryText(order: Pick<OrderListItem, 'prevExpiresAt' | 'newExpiresAt'>): string {
  if (order.newExpiresAt === null) {
    return EMPTY;
  }
  const prev = order.prevExpiresAt === null ? 'Chưa kích hoạt' : formatVnDate(order.prevExpiresAt);
  return `${prev} → ${formatVnDate(order.newExpiresAt)}`;
}

const COLUMNS: Readonly<Record<OrderColumnKey, TableColumnType<OrderListItem>>> = {
  createdAt: {
    title: 'Ngày',
    key: 'createdAt',
    render: (_, order) => (
      <Flex vertical>
        <DateTimeText value={order.createdAt} />
        {order.paidAt && <Text type="secondary">{`Thu: ${formatVnDateTime(order.paidAt)}`}</Text>}
      </Flex>
    ),
  },
  transferCode: { title: 'Mã CK', key: 'transferCode', dataIndex: 'transferCode' },
  customer: {
    title: 'Khách',
    key: 'customer',
    render: (_, order) => (
      <Flex vertical>
        <Link to={`/customers/${order.customer.id}`}>{order.customer.fullName}</Link>
        <Text type="secondary">{order.customer.code}</Text>
      </Flex>
    ),
  },
  type: { title: 'Loại', key: 'type', render: (_, order) => ORDER_TYPE_LABELS[order.type] },
  terms: {
    title: 'Gói / thời hạn',
    key: 'terms',
    render: (_, order) => termsLabel(order.planName, order),
  },
  listPrice: {
    title: 'Giá gốc',
    key: 'listPrice',
    align: 'right',
    render: (_, order) => <Money value={order.listPrice} />,
  },
  discountAmount: {
    title: 'Giảm giá',
    key: 'discountAmount',
    align: 'right',
    render: (_, order) => <Money value={order.discountAmount} />,
  },
  amountReceived: {
    title: 'Thực thu',
    key: 'amountReceived',
    align: 'right',
    render: (_, order) =>
      order.amountReceived === null ? EMPTY : <Money value={order.amountReceived} />,
  },
  createdBy: {
    title: 'Người tạo',
    key: 'createdBy',
    render: (_, order) => order.createdBy?.fullName ?? EMPTY,
  },
  confirmedBy: {
    title: 'Người xác nhận',
    key: 'confirmedBy',
    render: (_, order) => order.confirmedBy?.fullName ?? EMPTY,
  },
  expiry: { title: 'Hạn trước → hạn sau', key: 'expiry', render: (_, order) => expiryText(order) },
  receiptImage: {
    title: 'Ảnh biên lai',
    key: 'receiptImage',
    render: (_, order) => (order.hasReceiptImage ? 'Có' : EMPTY),
  },
  status: {
    title: 'Trạng thái',
    key: 'status',
    render: (_, order) => <OrderStatusTag status={order.status} />,
  },
  actions: {
    title: 'Thao tác',
    key: 'actions',
    render: (_, order) => <OrderActions order={order} />,
  },
};

/** Các cột của bảng đơn theo thứ tự `keys`. */
export function orderColumns(keys: readonly OrderColumnKey[]): TableColumnsType<OrderListItem> {
  return keys.map((key) => COLUMNS[key]);
}
