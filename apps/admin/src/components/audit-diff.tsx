import { Table, Typography, type TableColumnsType } from 'antd';
import { diffJson, type JsonDiffEntry } from '../utils/json-diff';

const { Text } = Typography;

const EMPTY = '—';
/** Nhãn khi cả giá trị không phải object (không có tên trường). */
const WHOLE_VALUE = '(toàn bộ)';

const VALUE_STYLE = { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } as const;

/** Chuỗi hiện nguyên văn, giá trị khác hiện dạng JSON. */
function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

const COLUMNS: TableColumnsType<JsonDiffEntry> = [
  {
    title: 'Trường',
    dataIndex: 'path',
    width: '30%',
    render: (path: string) => <Text code>{path === '' ? WHOLE_VALUE : path}</Text>,
  },
  {
    title: 'Trước',
    key: 'before',
    render: (_, entry) => (
      <span style={VALUE_STYLE}>{entry.kind === 'added' ? EMPTY : formatValue(entry.before)}</span>
    ),
  },
  {
    title: 'Sau',
    key: 'after',
    render: (_, entry) => (
      <span style={VALUE_STYLE}>{entry.kind === 'removed' ? EMPTY : formatValue(entry.after)}</span>
    ),
  },
];

export interface AuditDiffProps {
  before: unknown;
  after: unknown;
}

/**
 * Các trường thay đổi của một dòng nhật ký: Trường / Trước / Sau. Trường không đổi bị ẩn. Dùng ở
 * trang Nhật ký và tab Nhật ký của chi tiết khách.
 */
export function AuditDiff({ before, after }: AuditDiffProps) {
  const entries = diffJson(before, after);
  if (entries.length === 0) {
    return <Text type="secondary">Không có thay đổi</Text>;
  }
  return (
    <Table<JsonDiffEntry>
      size="small"
      rowKey="path"
      pagination={false}
      columns={COLUMNS}
      dataSource={entries}
    />
  );
}
