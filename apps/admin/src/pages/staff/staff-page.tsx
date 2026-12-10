import { DEFAULT_PAGE_SIZE, ErrorCode, type StaffItem } from '@license-system/shared';
import {
  Alert,
  App,
  Button,
  Empty,
  Flex,
  Popconfirm,
  Skeleton,
  Space,
  Switch,
  Table,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import {
  useDeleteStaff,
  useResetStaffPassword,
  useStaffList,
  useUpdateStaff,
} from '../../api/staff';
import { Money } from '../../components/money';
import { TempPasswordModal } from '../../components/temp-password-modal';
import { apiErrorCode, apiErrorDetails, apiErrorMessage } from '../../utils/api-error';
import { formatPercent } from './format-percent';
import { CREATE_TITLE, StaffFormDrawer } from './staff-form-drawer';

const { Title } = Typography;

const EMPTY = '—';
const EMPTY_TEXT = 'Chưa có nhân viên nào. Tạo nhân viên đầu tiên';
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const DELETED_MESSAGE = 'Đã xóa nhân viên.';
const ONE_TIME_NOTE = 'Mật khẩu chỉ hiện một lần. Nhân viên phải đổi mật khẩu khi đăng nhập.';

/** Thông điệp khi xóa nhân viên còn khách: có số khách thì nói rõ số khách. */
function deleteErrorMessage(err: unknown): string {
  const customerCount = apiErrorDetails(err).customerCount;
  if (apiErrorCode(err) === ErrorCode.STAFF_HAS_CUSTOMERS && typeof customerCount === 'number') {
    return `Nhân viên còn ${customerCount} khách phụ trách. Chuyển khách sang nhân viên khác trước khi xóa.`;
  }
  return apiErrorMessage(err);
}

type DrawerState = { open: false } | { open: true; staff?: StaffItem };

interface TempPasswordState {
  fullName: string;
  tempPassword: string;
}

/**
 * Trang Nhân viên (chỉ ADMIN, UX 3.12, FR-10 đến FR-14): bảng phân trang ở server kèm số khách, số
 * đơn và doanh thu tháng này; Drawer tạo / sửa; Switch kích hoạt; reset mật khẩu và xóa có xác nhận.
 */
export function StaffPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [drawer, setDrawer] = useState<DrawerState>({ open: false });
  const [temp, setTemp] = useState<TempPasswordState | null>(null);
  const staff = useStaffList({ page, pageSize });
  const update = useUpdateStaff();
  const remove = useDeleteStaff();
  const reset = useResetStaffPassword();
  const { message } = App.useApp();

  const openCreate = () => setDrawer({ open: true });

  const toggleActive = (item: StaffItem, isActive: boolean) => {
    update.mutate(
      { id: item.id, input: { isActive } },
      {
        onSuccess: () =>
          void message.success(isActive ? 'Đã kích hoạt nhân viên.' : 'Đã tắt nhân viên.'),
        onError: (err) => void message.error(apiErrorMessage(err)),
      },
    );
  };

  const resetPassword = (item: StaffItem) => {
    reset.mutate(item.id, {
      onSuccess: ({ tempPassword }) => setTemp({ fullName: item.fullName, tempPassword }),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  const closeTemp = () => {
    setTemp(null);
    reset.reset();
  };

  const deleteStaff = (item: StaffItem) => {
    remove.mutate(item.id, {
      onSuccess: () => void message.success(DELETED_MESSAGE),
      onError: (err) => void message.error(deleteErrorMessage(err)),
    });
  };

  const togglingId = update.isPending ? update.variables?.id : undefined;

  const columns: TableColumnsType<StaffItem> = [
    { title: 'Họ tên', dataIndex: 'fullName' },
    { title: 'Tên đăng nhập', dataIndex: 'username' },
    { title: 'SĐT', dataIndex: 'phone', render: (phone: string | null) => phone ?? EMPTY },
    {
      title: 'Kích hoạt',
      dataIndex: 'isActive',
      render: (isActive: boolean, item) => (
        <Switch
          checked={isActive}
          loading={togglingId === item.id}
          aria-label={`Kích hoạt ${item.fullName}`}
          onChange={(checked) => toggleActive(item, checked)}
        />
      ),
    },
    {
      title: 'Tỉ lệ HH',
      dataIndex: 'commissionRate',
      align: 'right',
      render: (rate: number) => formatPercent(rate),
    },
    { title: 'Số khách', dataIndex: 'customerCount', align: 'right' },
    { title: 'Số đơn tháng', dataIndex: 'monthOrderCount', align: 'right' },
    {
      title: 'Doanh thu tháng',
      dataIndex: 'monthRevenue',
      align: 'right',
      render: (value: number) => <Money value={value} />,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => setDrawer({ open: true, staff: item })}>
            Sửa
          </Button>
          <Popconfirm
            title={`Reset mật khẩu của ${item.fullName}?`}
            description="Mật khẩu cũ và mọi phiên đăng nhập của nhân viên sẽ hết hiệu lực."
            okText="Reset mật khẩu"
            cancelText="Hủy"
            onConfirm={() => resetPassword(item)}
          >
            <Button type="link" loading={reset.isPending && reset.variables === item.id}>
              Reset mật khẩu
            </Button>
          </Popconfirm>
          <Popconfirm
            title={`Xóa nhân viên ${item.fullName}?`}
            description="Nhân viên bị đăng xuất và không đăng nhập được nữa."
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => deleteStaff(item)}
          >
            <Button type="link" danger loading={remove.isPending && remove.variables === item.id}>
              Xóa
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Nhân viên
        </Title>
        <Button type="primary" onClick={openCreate}>
          {CREATE_TITLE}
        </Button>
      </Flex>
      {staff.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(staff.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {staff.isPending && <Skeleton active title={false} paragraph={{ rows: 8 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng "Chưa có nhân viên nào". */}
      {staff.data && (
        <Table<StaffItem>
          rowKey="id"
          columns={columns}
          dataSource={staff.data.items}
          loading={staff.isFetching}
          scroll={{ x: 'max-content' }}
          locale={{
            emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT}>
                <Button type="primary" onClick={openCreate}>
                  {CREATE_TITLE}
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total: staff.data.total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} nhân viên`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPageSize === pageSize ? nextPage : 1);
              setPageSize(nextPageSize);
            },
          }}
        />
      )}
      <StaffFormDrawer
        open={drawer.open}
        staff={drawer.open ? drawer.staff : undefined}
        onClose={() => setDrawer({ open: false })}
      />
      {temp && (
        <TempPasswordModal
          fullName={temp.fullName}
          tempPassword={temp.tempPassword}
          note={ONE_TIME_NOTE}
          onClose={closeTemp}
        />
      )}
    </>
  );
}
