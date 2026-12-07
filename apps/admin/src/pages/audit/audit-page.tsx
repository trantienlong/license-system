import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_TYPE_LABELS,
  DEFAULT_PAGE_SIZE,
  type AuditAction,
  type AuditActor,
  type AuditEntityType,
  type AuditLogItem,
  type AuditLogQuery,
} from '@license-system/shared';
import {
  Alert,
  DatePicker,
  Empty,
  Form,
  Select,
  Skeleton,
  Space,
  Table,
  Typography,
  type TableColumnsType,
} from 'antd';
import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { useAuditActors, useAuditLogs } from '../../api/audit-logs';
import { DateTimeText } from '../../components/date-time-text';
import { apiErrorMessage } from '../../utils/api-error';
import { AuditDiff } from './audit-diff';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

const DATE_FORMAT = 'DD/MM/YYYY';
const QUERY_DATE_FORMAT = 'YYYY-MM-DD';
const SYSTEM_ACTOR = 'Hệ thống';
const DELETED_ACTOR = 'Tài khoản đã xóa';
const EMPTY_TEXT = 'Không có nhật ký nào khớp bộ lọc.';
const EMPTY = '—';
const ALL = 'Tất cả';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

interface AuditFilterValues {
  actorId?: string;
  action?: AuditAction;
  entityType?: AuditEntityType;
  range?: [Dayjs | null, Dayjs | null] | null;
}

function actorName(actor: AuditActor): string {
  return `${actor.fullName} (${actor.username})`;
}

/** "Họ tên (username)"; không có người thực hiện là "Hệ thống"; user đã bị xóa hẳn thì báo đã xóa. */
function actorText(item: AuditLogItem): string {
  if (item.actor) {
    return actorName(item.actor);
  }
  return item.actorId === null ? SYSTEM_ACTOR : DELETED_ACTOR;
}

/** Nhãn của mã có trong danh sách hằng số; mã lạ (dòng cũ) hiện nguyên mã. */
function labelOf(labels: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(labels, code) ? (labels[code] ?? code) : code;
}

const ACTION_OPTIONS = Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => ({
  value,
  label,
}));
const ENTITY_TYPE_OPTIONS = Object.entries(AUDIT_ENTITY_TYPE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

function toQuery(filters: AuditFilterValues, page: number, pageSize: number): AuditLogQuery {
  const [from, to] = filters.range ?? [];
  return {
    page,
    pageSize,
    actorId: filters.actorId,
    action: filters.action,
    entityType: filters.entityType,
    from: from?.format(QUERY_DATE_FORMAT),
    to: to?.format(QUERY_DATE_FORMAT),
  };
}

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
  {
    title: 'Đối tượng',
    key: 'entity',
    render: (_, item) => (
      <Space size={4} wrap>
        <span>{labelOf(AUDIT_ENTITY_TYPE_LABELS, item.entityType)}</span>
        <Text type="secondary">{item.entityId}</Text>
      </Space>
    ),
  },
  {
    title: 'IP',
    dataIndex: 'ip',
    render: (ip: string | null) => ip ?? EMPTY,
  },
];

/**
 * Trang Nhật ký (chỉ ADMIN, UX mục 3.12): bảng chỉ đọc, lọc theo người thực hiện, hành động, đối
 * tượng, khoảng ngày; phân trang ở server. Mở rộng một dòng để xem trường trước / sau.
 */
export function AuditPage() {
  const [filters, setFilters] = useState<AuditFilterValues>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const logs = useAuditLogs(toQuery(filters, page, pageSize));
  const actors = useAuditActors();
  const error = logs.error ?? actors.error;

  const actorOptions = (actors.data ?? []).map((actor) => ({
    value: actor.id,
    label: actorName(actor),
  }));

  return (
    <>
      <Title level={3}>Nhật ký</Title>
      <Form<AuditFilterValues>
        name="audit-filter"
        layout="inline"
        onValuesChange={(_, values) => {
          setFilters(values);
          setPage(1);
        }}
        style={{ rowGap: 12, marginBottom: 16 }}
      >
        <Form.Item label="Người thực hiện" name="actorId">
          <Select
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            placeholder={ALL}
            options={actorOptions}
            loading={actors.isLoading}
            style={{ width: 240 }}
          />
        </Form.Item>
        <Form.Item label="Hành động" name="action">
          <Select allowClear placeholder={ALL} options={ACTION_OPTIONS} style={{ width: 220 }} />
        </Form.Item>
        <Form.Item label="Đối tượng" name="entityType">
          <Select
            allowClear
            placeholder={ALL}
            options={ENTITY_TYPE_OPTIONS}
            style={{ width: 180 }}
          />
        </Form.Item>
        <Form.Item label="Khoảng ngày" name="range">
          <RangePicker format={DATE_FORMAT} placeholder={['Từ ngày', 'Đến ngày']} />
        </Form.Item>
      </Form>
      {error && (
        <Alert type="error" showIcon title={apiErrorMessage(error)} style={{ marginBottom: 16 }} />
      )}
      {logs.isPending ? (
        // Lần tải đầu (chưa có dữ liệu): Skeleton thay bảng (UX mục 5). Các lần tải sau giữ bảng
        // cùng dòng cũ và chỉ hiện spinner của bảng.
        <Skeleton active title={false} paragraph={{ rows: 8 }} />
      ) : (
        <Table<AuditLogItem>
          rowKey="id"
          columns={COLUMNS}
          dataSource={logs.data?.items ?? []}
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
            total: logs.data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} dòng`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPageSize === pageSize ? nextPage : 1);
              setPageSize(nextPageSize);
            },
          }}
        />
      )}
    </>
  );
}
