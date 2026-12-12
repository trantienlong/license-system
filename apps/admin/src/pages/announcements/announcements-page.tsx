import {
  ANNOUNCEMENT_LEVEL_LABELS,
  ANNOUNCEMENT_TARGET_LABELS,
  AnnouncementLevel,
  AnnouncementTarget,
  type AdminMe,
  type AnnouncementItem,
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
  useAnnouncements,
  useDeleteAnnouncement,
  useUpdateAnnouncement,
} from '../../api/announcements';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';
import { formatVnDateTime } from '../../utils/vn-time';
import { AnnouncementFormDrawer, CREATE_TITLE, NO_END_TEXT } from './announcement-form-drawer';

const { Title } = Typography;

const PAGE_TITLE = 'Thông báo app';
const EMPTY_TEXT = 'Chưa có thông báo nào. Tạo thông báo đầu tiên';
const DELETE_CONFIRM = 'Xóa thông báo này?';
const UNKNOWN_PLAN_TEXT = 'gói đã xóa';

const LEVEL_TAG_COLORS: Readonly<Record<AnnouncementLevel, string>> = {
  INFO: 'blue',
  WARNING: 'orange',
};

/** Đối tượng: "Tất cả khách", "Gói: …", "Khách của tôi" (của người xem) hoặc "Khách của …". */
function targetText(item: AnnouncementItem, me: AdminMe | null): string {
  if (item.target === AnnouncementTarget.ALL) {
    return ANNOUNCEMENT_TARGET_LABELS.ALL;
  }
  if (item.target === AnnouncementTarget.PLAN) {
    return `Gói: ${item.planName ?? UNKNOWN_PLAN_TEXT}`;
  }
  return item.createdById === me?.id
    ? ANNOUNCEMENT_TARGET_LABELS.OWNER
    : `Khách của ${item.createdByName}`;
}

/** Hiệu lực theo giờ VN: bắt đầu – kết thúc, hoặc "Không thời hạn". */
function validityText(item: AnnouncementItem): string {
  const end = item.endsAt ? formatVnDateTime(item.endsAt) : NO_END_TEXT;
  return `${formatVnDateTime(item.startsAt)} – ${end}`;
}

type DrawerState = { open: false } | { open: true; announcement?: AnnouncementItem };

/**
 * Trang Thông báo app (mọi vai trò, UX 3.12, FR-110, FR-111): bảng thông báo chưa xóa trong phạm vi
 * (nhân viên chỉ thấy thông báo của mình; phân trang phía client), Switch "Bật", Drawer tạo / sửa có
 * xem trước, xóa có xác nhận. Rỗng, đang tải, lỗi theo UX mục 5.
 */
export function AnnouncementsPage() {
  const [drawer, setDrawer] = useState<DrawerState>({ open: false });
  const me = useMe();
  const announcements = useAnnouncements();
  const toggle = useUpdateAnnouncement();
  const remove = useDeleteAnnouncement();
  const { message } = App.useApp();

  const openCreate = () => setDrawer({ open: true });

  const toggleActive = (item: AnnouncementItem, isActive: boolean) => {
    toggle.mutate(
      { id: item.id, input: { isActive } },
      {
        onSuccess: () => void message.success(isActive ? 'Đã bật thông báo.' : 'Đã tắt thông báo.'),
        onError: (err) => void message.error(apiErrorMessage(err)),
      },
    );
  };

  const deleteAnnouncement = (item: AnnouncementItem) => {
    remove.mutate(item.id, {
      onSuccess: () => void message.success('Đã xóa thông báo.'),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  const togglingId = toggle.isPending ? toggle.variables?.id : undefined;

  const columns: TableColumnsType<AnnouncementItem> = [
    { title: 'Tiêu đề', dataIndex: 'title' },
    {
      title: 'Mức độ',
      dataIndex: 'level',
      render: (level: AnnouncementLevel) => (
        <Tag color={LEVEL_TAG_COLORS[level]}>{ANNOUNCEMENT_LEVEL_LABELS[level]}</Tag>
      ),
    },
    { title: 'Đối tượng', key: 'target', render: (_, item) => targetText(item, me) },
    { title: 'Người tạo', dataIndex: 'createdByName' },
    { title: 'Hiệu lực', key: 'validity', render: (_, item) => validityText(item) },
    {
      title: 'Bật',
      dataIndex: 'isActive',
      render: (isActive: boolean, item) => (
        <Switch
          checked={isActive}
          loading={togglingId === item.id}
          aria-label={`Bật ${item.title}`}
          onChange={(checked) => toggleActive(item, checked)}
        />
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => setDrawer({ open: true, announcement: item })}>
            Sửa
          </Button>
          <Popconfirm
            title={DELETE_CONFIRM}
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => deleteAnnouncement(item)}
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
      {announcements.error && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(announcements.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      {announcements.isPending && <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện bảng rỗng. */}
      {announcements.data && (
        <Table<AnnouncementItem>
          rowKey="id"
          columns={columns}
          dataSource={announcements.data}
          loading={announcements.isFetching}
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
      <AnnouncementFormDrawer
        open={drawer.open}
        announcement={drawer.open ? drawer.announcement : undefined}
        me={me}
        onClose={() => setDrawer({ open: false })}
      />
    </>
  );
}
