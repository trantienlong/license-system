import type { AppSettings, AppVersionItem } from '@license-system/shared';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Form,
  Popconfirm,
  Row,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useEffect, useState } from 'react';
import {
  useAppSettings,
  useAppVersions,
  useDeleteAppVersion,
  useUpdateAppSettings,
} from '../../api/app-versions';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { formatVnDate } from '../../utils/vn-time';
import { AppVersionFormDrawer, CREATE_TITLE } from './app-version-form-drawer';

const { Title, Text } = Typography;

const PAGE_TITLE = 'Phiên bản app';
const CONFIG_TITLE = 'Cấu hình phiên bản';
const EMPTY_TEXT = 'Chưa có phiên bản nào. Thêm phiên bản đầu tiên';
const DELETE_CONFIRM = 'Xóa phiên bản này?';
const NOT_CHOSEN = 'Chưa chọn';
const CONFIG_SAVED_MESSAGE = 'Đã lưu cấu hình phiên bản.';
const LATEST_TAG = 'Mới nhất';
const MIN_TAG = 'Tối thiểu';
const NOTES_MAX_WIDTH = 320;

/** Giá trị của form cấu hình. Ô `Select` bỏ chọn là `undefined`. */
interface AppConfigValues {
  latestVersion?: string | null;
  minSupportedVersion?: string | null;
}

interface AppConfigCardProps {
  versions: readonly AppVersionItem[];
  settings: AppSettings;
}

/**
 * Card "Cấu hình phiên bản": hai ô chọn chỉ có các bản trong danh sách, bỏ chọn là null. Lưu thì
 * gửi `PUT /settings/app` cả nhóm; lỗi 400 gắn vào đúng ô theo `details.fields`.
 */
function AppConfigCard({ versions, settings }: AppConfigCardProps) {
  const [form] = Form.useForm<AppConfigValues>();
  const save = useUpdateAppSettings();
  const { message } = App.useApp();
  const options = versions.map((item) => ({ value: item.version, label: item.version }));

  // Giá trị đã lưu (lần đầu và sau mỗi lần lưu thành công) đưa vào form.
  useEffect(() => {
    form.setFieldsValue(settings);
  }, [settings, form]);

  const submit = (values: AppConfigValues) => {
    save.mutate(
      {
        latestVersion: values.latestVersion ?? null,
        minSupportedVersion: values.minSupportedVersion ?? null,
      },
      {
        onSuccess: () => void message.success(CONFIG_SAVED_MESSAGE),
        onError: (err) => {
          type FieldErrors = Parameters<typeof form.setFields>[0];
          form.setFields(
            apiFieldErrors(err).map(({ field, message: error }) => ({
              name: field,
              errors: [error],
            })) as FieldErrors,
          );
          void message.error(apiErrorMessage(err));
        },
      },
    );
  };

  return (
    <Card title={CONFIG_TITLE} style={{ marginBottom: 16 }}>
      <Form<AppConfigValues>
        name="app-settings"
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={settings}
        onFinish={submit}
      >
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              label="Phiên bản mới nhất"
              name="latestVersion"
              extra="Phần mềm cũ hơn bản này được gợi ý cập nhật, kèm link tải và ghi chú."
            >
              <Select allowClear placeholder={NOT_CHOSEN} options={options} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              label="Phiên bản tối thiểu"
              name="minSupportedVersion"
              extra="Phần mềm cũ hơn bản này phải cập nhật mới dùng được."
            >
              <Select allowClear placeholder={NOT_CHOSEN} options={options} />
            </Form.Item>
          </Col>
        </Row>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          Lưu
        </Button>
      </Form>
    </Card>
  );
}

type DrawerState = { open: false } | { open: true; appVersion?: AppVersionItem };

/**
 * Trang Phiên bản app (chỉ ADMIN, UX 3.12, Story 3.4): Card chọn bản mới nhất / tối thiểu và bảng
 * phiên bản (thêm, sửa, xóa có xác nhận). Chờ cả danh sách lẫn cấu hình rồi mới dựng Card và bảng.
 */
export function AppVersionsPage() {
  const [drawer, setDrawer] = useState<DrawerState>({ open: false });
  const versions = useAppVersions();
  const settings = useAppSettings();
  const remove = useDeleteAppVersion();
  const { message } = App.useApp();

  const error = versions.error ?? settings.error;
  const loading = versions.isPending || settings.isPending;

  const openCreate = () => setDrawer({ open: true });

  const deleteVersion = (item: AppVersionItem) => {
    remove.mutate(item.id, {
      onSuccess: () => void message.success('Đã xóa phiên bản.'),
      onError: (err) => void message.error(apiErrorMessage(err)),
    });
  };

  const latest = settings.data?.latestVersion ?? null;
  const min = settings.data?.minSupportedVersion ?? null;

  const columns: TableColumnsType<AppVersionItem> = [
    {
      title: 'Số phiên bản',
      dataIndex: 'version',
      render: (version: string) => (
        <Space size={4} wrap>
          <Text strong>{version}</Text>
          {version === latest && <Tag color="blue">{LATEST_TAG}</Tag>}
          {version === min && <Tag color="orange">{MIN_TAG}</Tag>}
        </Space>
      ),
    },
    {
      title: 'Ngày phát hành',
      dataIndex: 'releasedAt',
      render: (releasedAt: string) => formatVnDate(releasedAt),
    },
    {
      title: 'Link tải',
      dataIndex: 'downloadUrl',
      render: (url: string) => (
        <Typography.Link href={url} target="_blank" rel="noopener noreferrer">
          {url}
        </Typography.Link>
      ),
    },
    {
      title: 'Ghi chú',
      dataIndex: 'releaseNotes',
      render: (notes: string | null) =>
        notes === null ? (
          <Text type="secondary">–</Text>
        ) : (
          <Text ellipsis={{ tooltip: notes }} style={{ maxWidth: NOTES_MAX_WIDTH }}>
            {notes}
          </Text>
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, item) => (
        <Space size={0} wrap>
          <Button type="link" onClick={() => setDrawer({ open: true, appVersion: item })}>
            Sửa
          </Button>
          <Popconfirm
            title={DELETE_CONFIRM}
            okText="Xóa"
            okButtonProps={{ danger: true }}
            cancelText="Hủy"
            onConfirm={() => deleteVersion(item)}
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
      {/* Lỗi khi chưa có dữ liệu: chỉ hiện Alert, không hiện Card và bảng rỗng. */}
      {versions.data && settings.data && (
        <>
          <AppConfigCard versions={versions.data} settings={settings.data} />
          <Table<AppVersionItem>
            rowKey="id"
            columns={columns}
            dataSource={versions.data}
            loading={versions.isFetching}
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
        </>
      )}
      <AppVersionFormDrawer
        open={drawer.open}
        appVersion={drawer.open ? drawer.appVersion : undefined}
        onClose={() => setDrawer({ open: false })}
      />
    </>
  );
}
