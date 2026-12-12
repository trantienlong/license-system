import {
  ERROR_MESSAGES,
  ErrorCode,
  RELEASED_DATE_REQUIRED_MESSAGE,
  appVersionCreateSchema,
  appVersionUpdateSchema,
  type AppVersionCreateInput,
  type AppVersionItem,
  type AppVersionUpdate,
} from '@license-system/shared';
import { App, Button, DatePicker, Drawer, Form, Input, Space, type FormRule } from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect } from 'react';
import { useCreateAppVersion, useUpdateAppVersion } from '../../api/app-versions';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { vnDateString, vnDay } from '../../utils/vn-time';
import { zodRule } from '../../utils/zod-rule';

const { shape } = appVersionCreateSchema;

export const CREATE_TITLE = 'Thêm phiên bản';
export const EDIT_TITLE = 'Sửa phiên bản';
const CREATED_MESSAGE = 'Đã thêm phiên bản.';
const SAVED_MESSAGE = 'Đã lưu phiên bản.';
const DRAWER_WIDTH = 480;
const FORM_NAME = 'app-version-form';
const DATE_FORMAT = 'DD/MM/YYYY';
const API_DATE_FORMAT = 'YYYY-MM-DD';

/** Giá trị của form. Ô trống của antd là `undefined` hoặc `null`; ô bắt buộc đã qua rule trước khi gửi. */
interface AppVersionFormValues {
  version: string;
  releasedDate: Dayjs;
  downloadUrl: string;
  releaseNotes?: string | null;
}

/** Ô sửa được (số phiên bản khóa khi sửa). */
type EditableKey = 'releasedDate' | 'downloadUrl' | 'releaseNotes';
const EDITABLE_KEYS: readonly EditableKey[] = ['releasedDate', 'downloadUrl', 'releaseNotes'];

/** Body từ giá trị form: ngày dạng `YYYY-MM-DD`, ghi chú trống là null. */
function toInput(values: AppVersionFormValues): AppVersionCreateInput {
  return {
    version: values.version,
    releasedDate: values.releasedDate.format(API_DATE_FORMAT),
    downloadUrl: values.downloadUrl,
    releaseNotes: values.releaseNotes ?? null,
  };
}

function toFormValues(item: AppVersionItem): AppVersionFormValues {
  return {
    version: item.version,
    releasedDate: vnDay(item.releasedAt),
    downloadUrl: item.downloadUrl,
    releaseNotes: item.releaseNotes,
  };
}

/** Các ô khác giá trị hiện tại của phiên bản, đã chuẩn hóa như API (trim, ghi chú rỗng là null). */
function changedFields(item: AppVersionItem, values: AppVersionFormValues): AppVersionUpdate {
  const parsed = appVersionUpdateSchema.parse(toInput(values));
  const current: Required<AppVersionUpdate> = {
    releasedDate: vnDateString(item.releasedAt),
    downloadUrl: item.downloadUrl,
    releaseNotes: item.releaseNotes,
  };
  const changes: Partial<Record<EditableKey, unknown>> = {};
  for (const key of EDITABLE_KEYS) {
    if (parsed[key] !== undefined && parsed[key] !== current[key]) {
      changes[key] = parsed[key];
    }
  }
  return changes as AppVersionUpdate;
}

/** Ngày phát hành bắt buộc (ô chọn ngày trả `Dayjs` hoặc rỗng). */
const releasedDateRule: FormRule = {
  validator: (_rule, value: Dayjs | null | undefined) =>
    value ? Promise.resolve() : Promise.reject(new Error(RELEASED_DATE_REQUIRED_MESSAGE)),
};

export interface AppVersionFormDrawerProps {
  open: boolean;
  /** Phiên bản đang sửa; không có thì Drawer ở chế độ thêm. */
  appVersion?: AppVersionItem;
  onClose: () => void;
}

/**
 * Drawer thêm / sửa phiên bản app (UX 3.12, Story 3.4). Kiểm tra từng ô bằng schema dùng chung với
 * API; ngày chọn theo lịch (mặc định hôm nay giờ VN), gửi `YYYY-MM-DD`. Số phiên bản khóa khi sửa
 * (sai thì xóa rồi thêm lại). Khi sửa chỉ gửi các ô đã đổi; không đổi gì thì đóng, không gửi.
 */
export function AppVersionFormDrawer({ open, appVersion, onClose }: AppVersionFormDrawerProps) {
  const [form] = Form.useForm<AppVersionFormValues>();
  const create = useCreateAppVersion();
  const update = useUpdateAppVersion();
  const { message } = App.useApp();
  const editing = appVersion !== undefined;
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(editing ? toFormValues(appVersion) : { releasedDate: vnDay(new Date()) });
    }
  }, [open, editing, appVersion, form]);

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
    if (apiErrorCode(err) === ErrorCode.APP_VERSION_TAKEN) {
      form.setFields([{ name: 'version', errors: [ERROR_MESSAGES.APP_VERSION_TAKEN] }]);
      return;
    }
    form.setFields(
      apiFieldErrors(err).map(({ field, message: error }) => ({
        name: field.split('.')[0],
        errors: [error],
      })) as FieldErrors,
    );
    void message.error(apiErrorMessage(err));
  };

  const done = (text: string) => () => {
    void message.success(text);
    onClose();
  };

  const submit = (values: AppVersionFormValues) => {
    if (editing) {
      const input = changedFields(appVersion, values);
      if (Object.keys(input).length === 0) {
        onClose();
        return;
      }
      update.mutate(
        { id: appVersion.id, input },
        { onSuccess: done(SAVED_MESSAGE), onError: showError },
      );
      return;
    }
    create.mutate(toInput(values), { onSuccess: done(CREATED_MESSAGE), onError: showError });
  };

  return (
    <Drawer
      title={editing ? EDIT_TITLE : CREATE_TITLE}
      open={open}
      onClose={onClose}
      size={DRAWER_WIDTH}
      destroyOnHidden
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={saving} onClick={() => form.submit()}>
            {editing ? 'Lưu' : CREATE_TITLE}
          </Button>
        </Space>
      }
    >
      <Form<AppVersionFormValues> form={form} layout="vertical" name={FORM_NAME} onFinish={submit}>
        <Form.Item
          label="Số phiên bản"
          name="version"
          required
          extra={editing ? 'Không sửa được số phiên bản. Sai thì xóa rồi thêm lại.' : undefined}
          rules={editing ? [] : [zodRule(shape.version)]}
        >
          <Input autoComplete="off" placeholder="Ví dụ 1.4.0" disabled={editing} />
        </Form.Item>
        <Form.Item label="Ngày phát hành" name="releasedDate" required rules={[releasedDateRule]}>
          <DatePicker format={DATE_FORMAT} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="Link tải"
          name="downloadUrl"
          required
          rules={[zodRule(shape.downloadUrl)]}
        >
          <Input autoComplete="off" placeholder="https://…" />
        </Form.Item>
        <Form.Item
          label="Ghi chú phát hành"
          name="releaseNotes"
          rules={[zodRule(shape.releaseNotes)]}
        >
          <Input.TextArea rows={4} />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
