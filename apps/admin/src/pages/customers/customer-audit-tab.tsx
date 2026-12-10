import { AUDIT_ACTION_LABELS, DEFAULT_PAGE_SIZE, type AuditLogItem } from '@license-system/shared';
import { Alert, Empty, Skeleton, Table, type TableColumnsType } from 'antd';
import { useState } from 'react';
import { useCustomerAudit } from '../../api/customers';
import { AuditDiff } from '../../components/audit-diff';
import { DateTimeText } from '../../components/date-time-text';
import { apiErrorMessage } from '../../utils/api-error';
import { actorText } from '../../utils/audit-actor';
import { labelOf } from '../../utils/label-of';

const EMPTY_TEXT = 'Chưa có nhật ký nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const COLUMNS: TableColumnsType<AuditLogItem> = [
  {
    title: 'Thời gian',
    dataIndex: 'createdAt',
    width: 160,
    render: (createdAt: string) => <DateTimeText value={createdAt} />,
  },
  {
    title: 'Người thực hiện',
    key: 'actor',
    render: (_, item) => actorText(item),
  },
  {
    title: 'Hành động',
    dataIndex: 'action',
    render: (action: string) => labelOf(AUDIT_ACTION_LABELS, action),
  },
];

export interface CustomerAuditTabProps {
  customerId: string;
}

/**
 * Tab Nhật ký của chi tiết khách (UX 3.5): bảng chỉ đọc các thao tác lên khách này, mới nhất trước,
 * phân trang ở server. Mở rộng một dòng để xem trường trước / sau. Chỉ render khi tab được chọn.
 */
export function CustomerAuditTab({ customerId }: CustomerAuditTabProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const logs = useCustomerAudit(customerId, { page, pageSize });

  if (logs.isPending) {
    return <Skeleton active title={false} paragraph={{ rows: 6 }} />;
  }
  if (!logs.data) {
    return <Alert type="error" showIcon title={apiErrorMessage(logs.error)} />;
  }
  return (
    <>
      {logs.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(logs.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Table<AuditLogItem>
        rowKey="id"
        columns={COLUMNS}
        dataSource={logs.data.items}
        loading={logs.isFetching}
        locale={{
          emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
        }}
        expandable={{
          expandedRowRender: (item) => <AuditDiff before={item.before} after={item.after} />,
        }}
        pagination={{
          current: page,
          pageSize,
          total: logs.data.total,
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          showTotal: (total) => `${total} dòng`,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPageSize === pageSize ? nextPage : 1);
            setPageSize(nextPageSize);
          },
        }}
      />
    </>
  );
}
