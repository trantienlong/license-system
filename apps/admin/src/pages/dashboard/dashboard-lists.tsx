import type { CustomerListItem, DashboardPendingOrder } from '@license-system/shared';
import {
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Row,
  Space,
  Table,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { DateTimeText } from '../../components/date-time-text';
import { DaysLeftTag } from '../../components/days-left-tag';
import { Money } from '../../components/money';
import { OrderConfirmModal } from '../../components/order-confirm-modal';
import { useWarnDays } from '../../hooks/use-warn-days';
import { termsLabel } from '../../utils/payment-form';
import { formatVnDate } from '../../utils/vn-time';
import { ExpiryRenewModal } from '../expiry/expiry-renew-modal';

const { Text } = Typography;

const NO_CUSTOMER_TEXT = 'Không có khách nào.';
const NO_ORDER_TEXT = 'Không có đơn nào.';

/** Khách đang gia hạn: giữ lại sau khi đóng (Modal QR của "Tạo đơn chờ thanh toán" còn mở). */
interface RenewTarget {
  id: string;
  open: boolean;
  /** Tăng mỗi lần bấm [Gia hạn]: mount lại Modal để tải lại chi tiết khách (kể cả sau một lần lỗi). */
  seq: number;
}

function emptyText(description: string) {
  return { emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description} /> };
}

export interface DashboardListsProps {
  /** Tối đa 10 khách sắp hết hạn, hạn gần nhất trước. */
  expiringSoon: readonly CustomerListItem[];
  /** Tối đa 10 đơn chờ thanh toán, tạo sớm nhất trước. */
  pendingOrders: readonly DashboardPendingOrder[];
  loading: boolean;
}

/**
 * Hai bảng nhỏ của Dashboard (UX 3.2): "Sắp hết hạn" ([Gia hạn] mở `RenewModal` của Story 2.9 sau
 * khi tải chi tiết khách, như Lịch hết hạn) và "Đơn chờ thanh toán" ([Xác nhận] mở hộp "Xác nhận
 * đã thu" có khối tóm tắt). Gia hạn hoặc xác nhận xong thì Dashboard tải lại (khóa dưới
 * `CUSTOMERS_KEY`).
 */
export function DashboardLists({ expiringSoon, pendingOrders, loading }: DashboardListsProps) {
  const warnDays = useWarnDays();
  const [renew, setRenew] = useState<RenewTarget | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const openRenew = useCallback(
    (id: string) => setRenew((current) => ({ id, open: true, seq: (current?.seq ?? 0) + 1 })),
    [],
  );
  const closeRenew = useCallback(
    () => setRenew((current) => current && { ...current, open: false }),
    [],
  );
  const closeConfirm = useCallback(() => setConfirmId(null), []);

  const customerColumns: TableColumnsType<CustomerListItem> = [
    { title: 'Mã', dataIndex: 'code', key: 'code' },
    {
      title: 'Họ tên',
      key: 'fullName',
      render: (_, item) => <Link to={`/customers/${item.id}`}>{item.fullName}</Link>,
    },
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
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Button size="small" onClick={() => openRenew(item.id)}>
          Gia hạn
        </Button>
      ),
    },
  ];

  const orderColumns: TableColumnsType<DashboardPendingOrder> = [
    { title: 'Mã CK', dataIndex: 'transferCode', key: 'transferCode' },
    {
      title: 'Khách',
      key: 'customer',
      render: (_, order) => (
        <Flex vertical>
          <Link to={`/customers/${order.customer.id}`}>{order.customer.fullName}</Link>
          <Text type="secondary">{order.customer.code}</Text>
        </Flex>
      ),
    },
    {
      title: 'Gói / thời hạn',
      key: 'terms',
      render: (_, order) => termsLabel(order.planName, order),
    },
    {
      title: 'Số tiền',
      key: 'amountDue',
      align: 'right',
      render: (_, order) => <Money value={order.amountDue} />,
    },
    {
      title: 'Ngày tạo',
      key: 'createdAt',
      render: (_, order) => <DateTimeText value={order.createdAt} />,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, order) => (
        <Button size="small" type="primary" onClick={() => setConfirmId(order.id)}>
          Xác nhận
        </Button>
      ),
    },
  ];

  return (
    <>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Sắp hết hạn" style={{ height: '100%' }}>
            <Table<CustomerListItem>
              rowKey="id"
              size="small"
              pagination={false}
              columns={customerColumns}
              dataSource={[...expiringSoon]}
              loading={loading}
              scroll={{ x: 'max-content' }}
              locale={emptyText(NO_CUSTOMER_TEXT)}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Đơn chờ thanh toán" style={{ height: '100%' }}>
            <Table<DashboardPendingOrder>
              rowKey="id"
              size="small"
              pagination={false}
              columns={orderColumns}
              dataSource={[...pendingOrders]}
              loading={loading}
              scroll={{ x: 'max-content' }}
              locale={emptyText(NO_ORDER_TEXT)}
            />
          </Card>
        </Col>
      </Row>
      {renew && (
        <ExpiryRenewModal
          key={renew.seq}
          customerId={renew.id}
          open={renew.open}
          onClose={closeRenew}
        />
      )}
      <OrderConfirmModal orderId={confirmId} onClose={closeConfirm} />
    </>
  );
}
