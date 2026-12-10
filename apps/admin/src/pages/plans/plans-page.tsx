import { formatDuration, type PlanItem } from '@license-system/shared';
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
import { useRef, useState, type DragEvent } from 'react';
import { useDeletePlan, usePlans, useReorderPlans, useUpdatePlan } from '../../api/plans';
import { Money } from '../../components/money';
import { apiErrorMessage } from '../../utils/api-error';
import { CREATE_TITLE, PlanFormDrawer } from './plan-form-drawer';

const { Title, Text } = Typography;

const PAGE_TITLE = 'Gói & giá';
const EMPTY_TEXT = 'Chưa có gói nào. Tạo gói đầu tiên';
const DRAG_HINT = 'Kéo để đổi thứ tự';
const DELETE_CONFIRM = 'Xóa gói này? Đơn cũ vẫn giữ gói.';
const DEFAULT_TAG = 'Mặc định';
const SET_DEFAULT_TEXT = 'Đặt làm mặc định';

/** Chuyển phần tử ở `from` tới vị trí `to`, các phần tử khác giữ thứ tự. Trả mảng mới. */
function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved as T);
  return result;
}

type DrawerState = { open: false } | { open: true; plan?: PlanItem };

/**
 * Trang Gói & giá (chỉ ADMIN, UX 3.12, FR-30 đến FR-32): bảng theo thứ tự hiển thị, kéo thả dòng
 * để đổi thứ tự (HTML5 drag & drop), Switch "Đang bán", đặt gói mặc định khi gia hạn, Drawer tạo /
 * sửa, xóa có xác nhận. Không phân trang (số gói ít).
 */
export function PlansPage() {
  const [drawer, setDrawer] = useState<DrawerState>({ open: false });
  const plans = usePlans();
  const toggle = useUpdatePlan();
  const makeDefault = useUpdatePlan();
  const remove = useDeletePlan();
  const reorder = useReorderPlans();
  const { message } = App.useApp();
  /** id của dòng đang kéo. */
  const dragging = useRef<string | null>(null);

  const openCreate = () => setDrawer({ open: true });

  const toggleActive = (item: PlanItem, isActive: boolean) => {
    toggle.mutate(
      { id: item.id, input: { isActive } },
      {
        onSuccess: () => void message.success(isActive ? 'Đã mở bán gói.' : 'Đã ngừng bán gói.'),
        onError: (err) => void message.error(apiErrorMessage(err)),
      },
    );
  };

  const setDefault = (item: PlanItem) => {
    makeDefault.mutate(
      { id: item.id, input: { isDefaultRenewal: true } },
      {
        onSuccess: () => void message.success('Đã đặt gói mặc định khi gia hạn.'),
        onError: (err) => void message.error(apiErrorMessage(err)),
      },
    );
  };

  const deletePlan = (item: PlanItem) => {
    remove.mutate(item.id, {
      onSuccess: () => void message.success('Đã xóa gói.'),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  /** Thả dòng đang kéo lên dòng `target`: dòng đang kéo chiếm vị trí của `target`. */
  const dropOn = (target: PlanItem) => {
    const items = plans.data ?? [];
    const ids = items.map((item) => item.id);
    const from = dragging.current === null ? -1 : ids.indexOf(dragging.current);
    const to = ids.indexOf(target.id);
    dragging.current = null;
    if (from < 0 || to < 0 || from === to) {
      return;
    }
    reorder.mutate(arrayMove(ids, from, to), {
      onSuccess: () => void message.success('Đã lưu thứ tự gói.'),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  const canDrag = !reorder.isPending;

  const onRow = (item: PlanItem) => ({
    draggable: canDrag,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      dragging.current = item.id;
      // Firefox chỉ bắt đầu kéo khi có dữ liệu. jsdom không có `dataTransfer`.
      event.dataTransfer?.setData('text/plain', item.id);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (canDrag && dragging.current !== null) {
        event.preventDefault();
      }
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      if (canDrag) {
        dropOn(item);
      }
    },
    onDragEnd: () => {
      dragging.current = null;
    },
  });

  const togglingId = toggle.isPending ? toggle.variables?.id : undefined;
  const defaultingId = makeDefault.isPending ? makeDefault.variables?.id : undefined;

  const columns: TableColumnsType<PlanItem> = [
    {
      key: 'drag',
      width: 40,
      render: () => (
        <span
          title={DRAG_HINT}
          aria-label={DRAG_HINT}
          style={{ cursor: canDrag ? 'grab' : 'not-allowed', userSelect: 'none' }}
        >
          ⠿
        </span>
      ),
    },
    {
      title: 'Tên gói',
      dataIndex: 'name',
      render: (name: string, item) => (
        <Space orientation="vertical" size={0}>
          <span>{name}</span>
          {item.description && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {item.description}
            </Text>
          )}
        </Space>
      ),
    },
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
    { title: 'Số máy', dataIndex: 'maxDevices', align: 'right' },
    {
      title: 'Đang bán',
      dataIndex: 'isActive',
      render: (isActive: boolean, item) => (
        <Switch
          checked={isActive}
          loading={togglingId === item.id}
          aria-label={`Đang bán ${item.name}`}
          onChange={(checked) => toggleActive(item, checked)}
        />
      ),
    },
    {
      title: 'Mặc định khi gia hạn',
      dataIndex: 'isDefaultRenewal',
      render: (isDefaultRenewal: boolean, item) =>
        isDefaultRenewal ? (
          <Tag color="blue">{DEFAULT_TAG}</Tag>
        ) : (
          <Button
            type="link"
            style={{ padding: 0 }}
            loading={defaultingId === item.id}
            onClick={() => setDefault(item)}
          >
            {SET_DEFAULT_TEXT}
          </Button>
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => setDrawer({ open: true, plan: item })}>
            Sửa
          </Button>
          <Popconfirm
            title={DELETE_CONFIRM}
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => deletePlan(item)}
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
      {plans.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(plans.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {plans.isPending && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng "Chưa có gói nào". */}
      {plans.data && (
        <Table<PlanItem>
          rowKey="id"
          columns={columns}
          dataSource={plans.data}
          loading={plans.isFetching && !reorder.isPending}
          pagination={false}
          scroll={{ x: 'max-content' }}
          onRow={onRow}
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
      <PlanFormDrawer
        open={drawer.open}
        plan={drawer.open ? drawer.plan : undefined}
        onClose={() => setDrawer({ open: false })}
      />
    </>
  );
}
