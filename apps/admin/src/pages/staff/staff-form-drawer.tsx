import {
  ERROR_MESSAGES,
  ErrorCode,
  staffCreateSchema,
  type StaffCreateInput,
  type StaffItem,
} from '@license-system/shared';
import { App, Button, Drawer, Form, Input, InputNumber, Space, Switch } from 'antd';
import { useEffect } from 'react';
import { useCreateStaff, useUpdateStaff } from '../../api/staff';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';

const { shape } = staffCreateSchema;

export const CREATE_TITLE = 'Tạo nhân viên';
export const EDIT_TITLE = 'Sửa nhân viên';
const CREATED_MESSAGE = 'Đã tạo nhân viên.';
const SAVED_MESSAGE = 'Đã lưu nhân viên.';
const EMAIL_HELP = 'Dùng để nhận link quên mật khẩu.';
const DRAWER_WIDTH = 480;

/** Giá trị của form: như body tạo nhân viên (ô trống của antd là `undefined` hoặc `null`). */
type StaffFormValues = StaffCreateInput;

const CREATE_DEFAULTS: Partial<StaffFormValues> = { commissionRate: 0, isActive: true };

function toFormValues(item: StaffItem): Partial<StaffFormValues> {
  return {
    fullName: item.fullName,
    username: item.username,
    phone: item.phone ?? '',
    zalo: item.zalo ?? '',
    email: item.email ?? '',
    commissionRate: item.commissionRate,
  };
}

export interface StaffFormDrawerProps {
  open: boolean;
  /** Nhân viên đang sửa; không có thì Drawer ở chế độ tạo. */
  staff?: StaffItem;
  onClose: () => void;
}

/**
 * Drawer tạo / sửa nhân viên (UX 3.12). Kiểm tra từng ô bằng schema dùng chung với API. Khi sửa,
 * tên đăng nhập chỉ đọc, không có ô mật khẩu (dùng Reset mật khẩu) và Kích hoạt (Switch trên bảng).
 */
export function StaffFormDrawer({ open, staff, onClose }: StaffFormDrawerProps) {
  const [form] = Form.useForm<StaffFormValues>();
  const create = useCreateStaff();
  const update = useUpdateStaff();
  const { message } = App.useApp();
  const editing = staff !== undefined;
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(editing ? toFormValues(staff) : CREATE_DEFAULTS);
    }
  }, [open, editing, staff, form]);

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
    if (apiErrorCode(err) === ErrorCode.USERNAME_TAKEN) {
      form.setFields([{ name: 'username', errors: [ERROR_MESSAGES.USERNAME_TAKEN] }]);
      return;
    }
    const fields = apiFieldErrors(err);
    form.setFields(
      fields.map(({ field, message: error }) => ({
        name: field.split('.'),
        errors: [error],
      })) as FieldErrors,
    );
    void message.error(apiErrorMessage(err));
  };

  const submit = (values: StaffFormValues) => {
    if (editing) {
      const { fullName, phone, zalo, email, commissionRate } = values;
      update.mutate(
        { id: staff.id, input: { fullName, phone, zalo, email, commissionRate } },
        {
          onSuccess: () => {
            void message.success(SAVED_MESSAGE);
            onClose();
          },
          onError: showError,
        },
      );
      return;
    }
    create.mutate(values, {
      onSuccess: () => {
        void message.success(CREATED_MESSAGE);
        onClose();
      },
      onError: showError,
    });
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
      <Form<StaffFormValues> form={form} layout="vertical" name="staff-form" onFinish={submit}>
        <Form.Item label="Họ tên" name="fullName" required rules={[zodRule(shape.fullName)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item
          label="Tên đăng nhập"
          name="username"
          required={!editing}
          rules={editing ? [] : [zodRule(shape.username)]}
        >
          <Input autoComplete="off" disabled={editing} />
        </Form.Item>
        {!editing && (
          <Form.Item
            label="Mật khẩu tạm"
            name="password"
            required
            rules={[zodRule(shape.password)]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        )}
        <Form.Item label="Số điện thoại" name="phone" rules={[zodRule(shape.phone)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Zalo" name="zalo" rules={[zodRule(shape.zalo)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Email" name="email" extra={EMAIL_HELP} rules={[zodRule(shape.email)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item
          label="Tỉ lệ hoa hồng (%)"
          name="commissionRate"
          rules={[zodRule(shape.commissionRate)]}
        >
          <InputNumber min={0} max={100} step={0.5} style={{ width: '100%' }} />
        </Form.Item>
        {!editing && (
          <Form.Item label="Kích hoạt" name="isActive" valuePropName="checked">
            <Switch />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  );
}
