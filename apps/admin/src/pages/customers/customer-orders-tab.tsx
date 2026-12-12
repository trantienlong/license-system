import { DEFAULT_PAGE_SIZE, type OrderListItem } from '@license-system/shared';
import { Alert, Empty, Skeleton, Table } from 'antd';
import { useState } from 'react';
import { useCustomerOrders } from '../../api/orders';
import { orderColumns, type OrderColumnKey } from '../../components/order-columns';
import { apiErrorMessage } from '../../utils/api-error';

const EMPTY_TEXT = 'Khách chưa có giao dịch nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** Cột theo thứ tự của tiêu chí Story 2.12 (FR-51, UX 3.5). */
const COLUMN_KEYS: readonly OrderColumnKey[] = [
  'createdAt',
  'type',
  'terms',
  'listPrice',
  'discountAmount',
  'amountReceived',
  'transferCode',
  'createdBy',
  'confirmedBy',
  'expiry',
  'receiptImage',
  'status',
  'actions',
];
const COLUMNS = orderColumns(COLUMN_KEYS);

export interface CustomerOrdersTabProps {
  customerId: string;
}

/**
 * Tab Giao dịch của chi tiết khách (Story 2.12, FR-51, UX 3.5): mọi đơn của khách, mới nhất trước,
 * phân trang ở server, cột Thao tác theo trạng thái (`OrderActions`). Chỉ render khi tab được chọn.
 */
export function CustomerOrdersTab({ customerId }: CustomerOrdersTabProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const orders = useCustomerOrders(customerId, { page, pageSize });

  if (orders.isPending) {
    return <Skeleton active title={false} paragraph={{ rows: 6 }} />;
  }
  if (!orders.data) {
    return <Alert type="error" showIcon title={apiErrorMessage(orders.error)} />;
  }
  return (
    <>
      {orders.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(orders.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Table<OrderListItem>
        rowKey="id"
        columns={COLUMNS}
        dataSource={orders.data.items}
        loading={orders.isFetching}
        scroll={{ x: 'max-content' }}
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
        }}
        pagination={{
          current: page,
          pageSize,
          total: orders.data.total,
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          showTotal: (total) => `${total} đơn`,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPageSize === pageSize ? nextPage : 1);
            setPageSize(nextPageSize);
          },
        }}
      />
    </>
  );
}
