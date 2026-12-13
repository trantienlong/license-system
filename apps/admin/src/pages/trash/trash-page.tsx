import {
  ADMIN_ROLE_LABELS,
  AdminRole,
  DEFAULT_PAGE_SIZE,
  DISCOUNT_TYPE_LABELS,
  DiscountType,
  TRASH_TYPES,
  TRASH_TYPE_LABELS,
  TrashType,
  formatDuration,
  trashAnnouncementTargetText,
  type TrashAnnouncementItem,
  type TrashCustomerItem,
  type TrashItemMap,
} from '@license-system/shared';
import {
  Alert,
  App,
  Button,
  Empty,
  Skeleton,
  Space,
  Table,
  Tabs,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import { usePurgeTrashItem, useRestoreTrashItem, useTrash } from '../../api/trash';
import { Money } from '../../components/money';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';
import { formatVnDate, formatVnDateTime } from '../../utils/vn-time';

const { Title } = Typography;

const PAGE_TITLE = 'Thùng rác';
const EMPTY = '—';
const NOT_ACTIVATED_TEXT = 'Chưa kích hoạt';
const NO_END_TEXT = 'Không thời hạn';
const RESTORE_LABEL = 'Khôi phục';
const PURGE_LABEL = 'Xóa vĩnh viễn';
const PURGE_TAIL = 'Nhật ký vẫn giữ. Không hoàn tác được.';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** Cách hiện một loại bản ghi: cột riêng, câu xác nhận, câu khi rỗng. */
interface TrashTypeView<T extends TrashType> {
  /** Cột riêng của loại, trước "Ngày xóa" và "Thao tác". */
  columns: (isAdmin: boolean) => TableColumnsType<TrashItemMap[T]>;
  restoreTitle: (item: TrashItemMap[T]) => string;
  restoreContent?: string;
  purgeTitle: (item: TrashItemMap[T]) => string;
  /** Dữ liệu sẽ mất, kết thúc bằng "Không hoàn tác được.". */
  purgeContent: string;
  emptyText: string;
}

function emptyText(noun: string): string {
  return `Không có ${noun} nào trong thùng rác.`;
}

const OWNER_COLUMN: TableColumnsType<TrashCustomerItem>[number] = {
  title: 'Người phụ trách',
  key: 'owner',
  render: (_, item) => item.owner?.fullName ?? EMPTY,
};

/** Hiệu lực theo giờ VN: bắt đầu – kết thúc, hoặc "Không thời hạn". */
function validityText(item: TrashAnnouncementItem): string {
  const end = item.endsAt ? formatVnDateTime(item.endsAt) : NO_END_TEXT;
  return `${formatVnDateTime(item.startsAt)} – ${end}`;
}

const VIEWS: { [T in TrashType]: TrashTypeView<T> } = {
  customer: {
    columns: (isAdmin) => [
      { title: 'Mã', dataIndex: 'code' },
      { title: 'Họ tên', dataIndex: 'fullName' },
      { title: 'Username', dataIndex: 'username' },
      {
        title: 'Hết hạn',
        dataIndex: 'expiresAt',
        // Hạn luôn là 23:59:59 giờ VN: chỉ hiện ngày, như danh sách khách.
        render: (expiresAt: string | null) =>
          expiresAt ? formatVnDate(expiresAt) : NOT_ACTIVATED_TEXT,
      },
      ...(isAdmin ? [OWNER_COLUMN] : []),
    ],
    restoreTitle: (item) => `Khôi phục khách ${item.code}?`,
    restoreContent: 'Khách giữ nguyên hạn dùng và thiết bị; phần mềm đang mở phải đăng nhập lại.',
    purgeTitle: (item) => `Xóa vĩnh viễn khách ${item.code}?`,
    purgeContent:
      'Đơn hàng, ảnh biên lai, thiết bị, phiên, lịch sử đăng nhập và sử dụng của khách sẽ mất; ' +
      `doanh thu cũ của khách không còn trong thống kê. ${PURGE_TAIL}`,
    emptyText: emptyText('khách hàng'),
  },
  staff: {
    columns: () => [
      { title: 'Họ tên', dataIndex: 'fullName' },
      { title: 'Username', dataIndex: 'username' },
      {
        title: 'Vai trò',
        dataIndex: 'role',
        render: (role: AdminRole) => ADMIN_ROLE_LABELS[role],
      },
    ],
    restoreTitle: (item) => `Khôi phục nhân viên ${item.fullName}?`,
    purgeTitle: (item) => `Xóa vĩnh viễn nhân viên ${item.fullName}?`,
    purgeContent: `Tài khoản, phiên đăng nhập và thông báo của nhân viên sẽ mất. ${PURGE_TAIL}`,
    emptyText: emptyText('nhân viên'),
  },
  plan: {
    columns: () => [
      { title: 'Tên', dataIndex: 'name' },
      {
        title: 'Thời hạn',
        key: 'duration',
        render: (_, item) => formatDuration(item.durationValue, item.durationUnit),
      },
      {
        title: 'Giá',
        dataIndex: 'price',
        align: 'right',
        render: (price: number) => <Money value={price} />,
      },
    ],
    restoreTitle: (item) => `Khôi phục gói ${item.name}?`,
    purgeTitle: (item) => `Xóa vĩnh viễn gói ${item.name}?`,
    purgeContent: `Gói sẽ mất khỏi hệ thống. ${PURGE_TAIL}`,
    emptyText: emptyText('gói'),
  },
  discount: {
    columns: () => [
      { title: 'Mã', dataIndex: 'code' },
      {
        title: 'Loại',
        dataIndex: 'type',
        render: (type: DiscountType) => DISCOUNT_TYPE_LABELS[type],
      },
      {
        title: 'Giá trị',
        dataIndex: 'value',
        align: 'right',
        render: (value: number, item) =>
          item.type === DiscountType.PERCENT ? `${value}%` : <Money value={value} />,
      },
    ],
    restoreTitle: (item) => `Khôi phục mã ${item.code}?`,
    purgeTitle: (item) => `Xóa vĩnh viễn mã ${item.code}?`,
    purgeContent: `Mã giảm giá sẽ mất khỏi hệ thống. ${PURGE_TAIL}`,
    emptyText: emptyText('mã giảm giá'),
  },
  announcement: {
    columns: () => [
      { title: 'Tiêu đề', dataIndex: 'title' },
      { title: 'Đối tượng', key: 'target', render: (_, item) => trashAnnouncementTargetText(item) },
      { title: 'Hiệu lực', key: 'validity', render: (_, item) => validityText(item) },
    ],
    restoreTitle: (item) => `Khôi phục thông báo ${item.title}?`,
    purgeTitle: (item) => `Xóa vĩnh viễn thông báo ${item.title}?`,
    purgeContent: `Thông báo sẽ mất khỏi hệ thống. ${PURGE_TAIL}`,
    emptyText: emptyText('thông báo app'),
  },
};

interface TrashTableProps<T extends TrashType> {
  type: T;
  isAdmin: boolean;
}

/**
 * Bảng thùng rác của một loại: phân trang ở server, [Khôi phục] (có xác nhận) và, chỉ với ADMIN,
 * [Xóa vĩnh viễn] (xác nhận nút đỏ). Thao tác xong thì thùng rác tải lại nên dòng biến mất.
 */
function TrashTable<T extends TrashType>({ type, isAdmin }: TrashTableProps<T>) {
  const view: TrashTypeView<T> = VIEWS[type];
  const { message, modal } = App.useApp();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const trash = useTrash(type, page, pageSize);
  const restore = useRestoreTrashItem();
  const purge = usePurgeTrashItem();

  // Khôi phục / xóa dòng cuối của trang cuối: lùi về trang cuối còn dữ liệu.
  const total = trash.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (trash.data && !trash.isPlaceholderData && page > lastPage) {
    setPage(lastPage);
  }

  const showError = (err: unknown) => void message.error(apiErrorMessage(err));

  const confirmRestore = (item: TrashItemMap[T]) => {
    modal.confirm({
      title: view.restoreTitle(item),
      content: view.restoreContent,
      okText: RESTORE_LABEL,
      cancelText: 'Hủy',
      onOk: () =>
        restore
          .mutateAsync({ type, id: item.id })
          .then(() => void message.success('Đã khôi phục.'), showError),
    });
  };

  const confirmPurge = (item: TrashItemMap[T]) => {
    modal.confirm({
      title: view.purgeTitle(item),
      content: view.purgeContent,
      okText: PURGE_LABEL,
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () =>
        purge
          .mutateAsync({ type, id: item.id })
          .then(() => void message.success('Đã xóa vĩnh viễn.'), showError),
    });
  };

  const columns: TableColumnsType<TrashItemMap[T]> = [
    ...view.columns(isAdmin),
    {
      title: 'Ngày xóa',
      dataIndex: 'deletedAt',
      render: (deletedAt: string) => formatVnDateTime(deletedAt),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => confirmRestore(item)}>
            {RESTORE_LABEL}
          </Button>
          {isAdmin && (
            <Button type="link" danger onClick={() => confirmPurge(item)}>
              {PURGE_LABEL}
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      {trash.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(trash.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {trash.isPending ? (
        // Lần tải đầu: Skeleton thay bảng (UX mục 5). Đổi trang thì giữ bảng cùng dòng cũ.
        <Skeleton active title={false} paragraph={{ rows: 6 }} />
      ) : (
        // Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng.
        trash.data && (
          <Table<TrashItemMap[T]>
            rowKey="id"
            columns={columns}
            dataSource={trash.data.items}
            loading={trash.isFetching}
            scroll={{ x: 'max-content' }}
            locale={{
              emptyText: (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={view.emptyText} />
              ),
            }}
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              showTotal: (count) => `${count} dòng`,
              onChange: (nextPage, nextPageSize) => {
                setPage(nextPageSize === pageSize ? nextPage : 1);
                setPageSize(nextPageSize);
              },
            }}
          />
        )
      )}
    </>
  );
}

/**
 * Trang Thùng rác (UX 3.12, FR-125, FR-126, Story 7.1): bản ghi đã xóa mềm, xóa sau đứng trước.
 * ADMIN: một tab mỗi loại (khách, nhân viên, gói, mã giảm giá, thông báo app), [Khôi phục] và [Xóa
 * vĩnh viễn]. Vai trò khác (fail closed): chỉ bảng khách của mình, không tab, không [Xóa vĩnh viễn],
 * không cột "Người phụ trách". Mỗi tab có trang riêng; đổi tab thì về trang 1.
 */
export function TrashPage() {
  const isAdmin = useMe()?.role === AdminRole.ADMIN;
  const [type, setType] = useState<TrashType>(TrashType.CUSTOMER);

  return (
    <>
      <Title level={3}>{PAGE_TITLE}</Title>
      {isAdmin ? (
        <Tabs
          activeKey={type}
          onChange={(key) => setType(key as TrashType)}
          items={TRASH_TYPES.map((key) => ({
            key,
            label: TRASH_TYPE_LABELS[key],
            // Chỉ tab đang chọn được render (và gọi API); quay lại tab thì bắt đầu từ trang 1.
            children: key === type ? <TrashTable key={key} type={key} isAdmin /> : null,
          }))}
        />
      ) : (
        <TrashTable type={TrashType.CUSTOMER} isAdmin={false} />
      )}
    </>
  );
}
