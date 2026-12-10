import {
  DISCOUNT_TYPE_LABELS,
  DiscountType,
  type DiscountCodeItem,
  type PlanItem,
} from '@license-system/shared';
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
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';
import {
  useDeleteDiscountCode,
  useDiscountCodes,
  useUpdateDiscountCode,
} from '../../api/discount-codes';
import { usePlans } from '../../api/plans';
import { Money } from '../../components/money';
import { apiErrorMessage } from '../../utils/api-error';
import { formatVnDate } from '../../utils/vn-time';
import {
  CREATE_TITLE,
  DELETED_PLAN_TEXT,
  DiscountFormDrawer,
  EVERY_PLAN_TEXT,
  UNLIMITED_TEXT,
} from './discount-form-drawer';

const { Title } = Typography;

const PAGE_TITLE = 'Mã giảm giá';
const EMPTY_TEXT = 'Chưa có mã giảm giá nào. Tạo mã đầu tiên';
const DELETE_CONFIRM = 'Xóa mã này? Đơn đã dùng mã vẫn giữ số tiền đã giảm.';

/** Hiệu lực theo ngày giờ VN: hai đầu, một đầu, hoặc không giới hạn. */
function validityText(item: DiscountCodeItem): string {
  const start = item.startsAt ? formatVnDate(item.startsAt) : null;
  const end = item.endsAt ? formatVnDate(item.endsAt) : null;
  if (start && end) {
    return `${start} – ${end}`;
  }
  if (start) {
    return `Từ ${start}`;
  }
  if (end) {
    return `Đến ${end}`;
  }
  return UNLIMITED_TEXT;
}

function usageText(item: DiscountCodeItem): string {
  return `${item.usedCount} / ${item.maxUses ?? UNLIMITED_TEXT}`;
}

type DrawerState = { open: false } | { open: true; discountCode?: DiscountCodeItem };

/**
 * Trang Mã giảm giá (chỉ ADMIN, UX 3.12, FR-50): bảng mã chưa xóa (phân trang phía client), Switch
 * "Bật", Drawer tạo / sửa, xóa có xác nhận. Chờ cả danh sách mã lẫn danh sách gói (tên gói áp dụng).
 */
export function DiscountsPage() {
  const [drawer, setDrawer] = useState<DrawerState>({ open: false });
  const codes = useDiscountCodes();
  const plans = usePlans();
  const toggle = useUpdateDiscountCode();
  const remove = useDeleteDiscountCode();
  const { message } = App.useApp();

  const error = codes.error ?? plans.error;
  const loading = codes.isPending || plans.isPending;
  const planList: readonly PlanItem[] = plans.data ?? [];
  const planNames = new Map(planList.map((plan) => [plan.id, plan.name]));

  const openCreate = () => setDrawer({ open: true });

  const toggleActive = (item: DiscountCodeItem, isActive: boolean) => {
    toggle.mutate(
      { id: item.id, input: { isActive } },
      {
        onSuccess: () => void message.success(isActive ? 'Đã bật mã.' : 'Đã tắt mã.'),
        onError: (err) => void message.error(apiErrorMessage(err)),
      },
    );
  };

  const deleteCode = (item: DiscountCodeItem) => {
    remove.mutate(item.id, {
      onSuccess: () => void message.success('Đã xóa mã.'),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  const togglingId = toggle.isPending ? toggle.variables?.id : undefined;

  const columns: TableColumnsType<DiscountCodeItem> = [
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
    { title: 'Hiệu lực', key: 'validity', render: (_, item) => validityText(item) },
    {
      title: 'Đã dùng / Tối đa',
      key: 'usage',
      align: 'right',
      render: (_, item) => usageText(item),
    },
    {
      title: 'Gói áp dụng',
      dataIndex: 'planIds',
      render: (planIds: string[]) =>
        planIds.length === 0 ? (
          EVERY_PLAN_TEXT
        ) : (
          <Space size={[0, 4]} wrap>
            {planIds.map((id) => (
              <Tag key={id}>{planNames.get(id) ?? DELETED_PLAN_TEXT}</Tag>
            ))}
          </Space>
        ),
    },
    {
      title: 'Bật',
      dataIndex: 'isActive',
      render: (isActive: boolean, item) => (
        <Switch
          checked={isActive}
          loading={togglingId === item.id}
          aria-label={`Bật ${item.code}`}
          onChange={(checked) => toggleActive(item, checked)}
        />
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => setDrawer({ open: true, discountCode: item })}>
            Sửa
          </Button>
          <Popconfirm
            title={DELETE_CONFIRM}
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => deleteCode(item)}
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
          {PAGE_TITLE}
        </Title>
        <Button type="primary" onClick={openCreate}>
          {CREATE_TITLE}
        </Button>
      </Flex>
      {error && (
        <Alert type="error" showIcon title={apiErrorMessage(error)} style={{ marginBottom: 16 }} />
      )}
      {loading && !error && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng "Chưa có mã giảm giá nào". */}
      {codes.data && plans.data && (
        <Table<DiscountCodeItem>
          rowKey="id"
          columns={columns}
          dataSource={codes.data}
          loading={codes.isFetching}
          pagination={{ hideOnSinglePage: true }}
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
        />
      )}
      <DiscountFormDrawer
        open={drawer.open}
        discountCode={drawer.open ? drawer.discountCode : undefined}
        plans={planList}
        onClose={() => setDrawer({ open: false })}
      />
    </>
  );
}
