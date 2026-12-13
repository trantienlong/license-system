import {
  AdminRole,
  DEFAULT_PAGE_SIZE,
  LOGIN_FAILURE_REASONS,
  LOGIN_RESULT_LABELS,
  LoginResult,
  loginReasonLabel,
  type LoginEventItem,
  type LoginFailureReason,
  type LoginStatsQueryInput,
} from '@license-system/shared';
import { Alert, Card, Empty, Flex, Select, Skeleton, Table, Typography } from 'antd';
import { useState } from 'react';
import { useLoginStats } from '../../api/login-stats';
import { CustomerSelect } from '../../components/customer-select';
import { DateRangeFilter } from '../../components/date-range-filter';
import { ExportButton } from '../../components/export-button';
import { loginEventColumns } from '../../components/login-event-columns';
import { StaffSelect } from '../../components/staff-select';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { defaultDateRange, type DateRangeValue } from '../../utils/date-range-presets';
import { LoginsChart } from './logins-chart';

const { Title } = Typography;

const EMPTY_TEXT = 'Không có lượt đăng nhập nào.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const COLUMNS = loginEventColumns({ withCustomer: true });

const RESULT_OPTIONS = Object.values(LoginResult).map((result) => ({
  value: result,
  label: LOGIN_RESULT_LABELS[result],
}));
const REASON_OPTIONS = LOGIN_FAILURE_REASONS.map((reason) => ({
  value: reason,
  label: loginReasonLabel(reason) ?? reason,
}));

/** Bộ lọc ngoài khoảng ngày. */
interface LoginFilters {
  customerId?: string;
  result?: LoginResult;
  reason?: LoginFailureReason;
  staffId?: string;
}

/** Thông điệp lỗi: lỗi tham số thì câu của trường đầu tiên (ví dụ khoảng quá dài), còn lại theo mã. */
function errorText(err: unknown): string {
  return apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err);
}

/**
 * Trang Đăng nhập `/stats/logins` (Story 6.6, FR-102, UX 3.10): lượt đăng nhập phần mềm của khách
 * trong phạm vi. Thanh lọc: khoảng thời gian (FR-107, mặc định "Tháng này"), Khách, Kết quả, Lý do,
 * và Nhân viên (người phụ trách, chỉ ADMIN; STAFF luôn chỉ thấy khách của mình). Đổi bộ lọc nào cũng
 * về trang 1. Biểu đồ cột chồng thành công / thất bại theo ngày, bảng chi tiết phân trang ở server
 * (lượt sai username chỉ ADMIN thấy, khách "Không xác định"); [Xuất Excel] tải mọi lượt cùng bộ lọc.
 */
export function LoginsPage() {
  const me = useMe();
  const isAdmin = me?.role === AdminRole.ADMIN;
  const [range, setRange] = useState(() => defaultDateRange());
  const [filters, setFilters] = useState<LoginFilters>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const params = {
    from: range.from,
    to: range.to,
    customerId: filters.customerId,
    result: filters.result,
    reason: filters.reason,
    staffId: isAdmin ? filters.staffId : undefined,
  } satisfies LoginStatsQueryInput;
  const logins = useLoginStats({ ...params, page, pageSize });

  const updateFilters = (patch: Partial<LoginFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  const updateRange = (value: DateRangeValue) => {
    setRange(value);
    setPage(1);
  };

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Đăng nhập
        </Title>
        <ExportButton path="/stats/logins" params={params} />
      </Flex>
      <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
        <DateRangeFilter value={range} onChange={updateRange} />
        <CustomerSelect
          value={filters.customerId}
          onChange={(customerId) => updateFilters({ customerId })}
        />
        <Select<LoginResult>
          aria-label="Kết quả"
          allowClear
          placeholder="Kết quả"
          options={RESULT_OPTIONS}
          value={filters.result}
          onChange={(result?: LoginResult) => updateFilters({ result })}
          style={{ width: 140 }}
        />
        <Select<LoginFailureReason>
          aria-label="Lý do"
          allowClear
          placeholder="Lý do"
          options={REASON_OPTIONS}
          value={filters.reason}
          onChange={(reason?: LoginFailureReason) => updateFilters({ reason })}
          popupMatchSelectWidth={false}
          style={{ width: 220 }}
        />
        {isAdmin && me && (
          <StaffSelect
            me={me}
            label="Nhân viên"
            value={filters.staffId}
            onChange={(staffId) => updateFilters({ staffId })}
          />
        )}
      </Flex>
      {logins.error && (
        <Alert type="error" showIcon title={errorText(logins.error)} style={{ marginBottom: 16 }} />
      )}
      {logins.isPending && <Skeleton active paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert. */}
      {logins.data && (
        <>
          <Card size="small" title="Thành công / thất bại theo ngày" style={{ marginBottom: 16 }}>
            <LoginsChart stats={logins.data} />
          </Card>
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
        </>
      )}
    </>
  );
}
