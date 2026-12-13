import {
  DEFAULT_PAGE_SIZE,
  LOGIN_RESULT_LABELS,
  LoginResult,
  type LoginEventItem,
} from '@license-system/shared';
import { Alert, Empty, Flex, Segmented, Skeleton, Table } from 'antd';
import { useState } from 'react';
import { useCustomerLogins } from '../../api/login-stats';
import { loginEventColumns } from '../../components/login-event-columns';
import { apiErrorMessage } from '../../utils/api-error';

const EMPTY_TEXT = 'Khách chưa có lượt đăng nhập nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const COLUMNS = loginEventColumns({ withCustomer: false });

/** Bộ lọc kết quả: "Tất cả" là không gửi `result`. */
type ResultFilter = 'ALL' | LoginResult;

const RESULT_OPTIONS: { value: ResultFilter; label: string }[] = [
  { value: 'ALL', label: 'Tất cả' },
  { value: LoginResult.SUCCESS, label: LOGIN_RESULT_LABELS.SUCCESS },
  { value: LoginResult.FAILED, label: LOGIN_RESULT_LABELS.FAILED },
];

export interface CustomerLoginsTabProps {
  customerId: string;
}

/**
 * Tab Lịch sử đăng nhập của chi tiết khách (Story 6.6, FR-24, UX 3.5): các lượt đăng nhập phần mềm
 * của khách, mới nhất trước, lọc kết quả (Tất cả | Thành công | Thất bại; đổi thì về trang 1), phân
 * trang ở server. Chỉ render khi tab được chọn.
 */
export function CustomerLoginsTab({ customerId }: CustomerLoginsTabProps) {
  const [result, setResult] = useState<ResultFilter>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const logins = useCustomerLogins(customerId, {
    result: result === 'ALL' ? undefined : result,
    page,
    pageSize,
  });

  return (
    <Flex vertical gap={16}>
      <Segmented<ResultFilter>
        aria-label="Kết quả"
        options={RESULT_OPTIONS}
        value={result}
        onChange={(value) => {
          setResult(value);
          setPage(1);
        }}
        style={{ alignSelf: 'flex-start' }}
      />
      {logins.isPending && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {logins.error && <Alert type="error" showIcon title={apiErrorMessage(logins.error)} />}
      {logins.data && (
        <Table<LoginEventItem>
          rowKey="id"
          columns={COLUMNS}
          dataSource={logins.data.items}
          loading={logins.isFetching}
          scroll={{ x: 'max-content' }}
          locale={{
            emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT} />,
          }}
          pagination={{
            current: page,
            pageSize,
            total: logins.data.total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} lượt`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPageSize === pageSize ? nextPage : 1);
              setPageSize(nextPageSize);
            },
          }}
        />
      )}
    </Flex>
  );
}
