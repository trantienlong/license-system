import {
  ERROR_MESSAGES,
  ErrorCode,
  PLAN_MAX_DEVICES_MAX,
  customerCreateSchema,
  type CustomerCreateInput,
} from '@license-system/shared';
import { App, Button, Drawer, Form, Input, InputNumber, Space } from 'antd';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateCustomer } from '../../api/customers';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { generatePassword } from '../../utils/generate-password';
import { zodRule } from '../../utils/zod-rule';

const { shape } = customerCreateSchema;

export const CREATE_CUSTOMER_TITLE = 'Tạo khách';
const CREATED_MESSAGE = 'Đã tạo khách.';
const DRAWER_WIDTH = 560;
const FORM_NAME = 'customer-create';
/** id antd đặt cho ô mật khẩu (`<tên form>_<tên trường>`), để nhãn trỏ đúng ô. */
const PASSWORD_INPUT_ID = `${FORM_NAME}_password`;
const MAX_DEVICES_HELP = 'Để trống để dùng số máy mặc định trong Cấu hình.';
const COPY_FAILED_MESSAGE = 'Không sao chép được. Chọn mật khẩu rồi sao chép thủ công.';

/** Giá trị của form: như body tạo khách (ô trống của antd là `undefined` hoặc `null`). */
type CustomerFormValues = CustomerCreateInput;

/**
 * Ô Mật khẩu kèm nút sinh ngẫu nhiên và sao chép. Nằm trong Drawer (`destroyOnHidden`) nên đóng
 * Drawer thì trạng thái hiện / ẩn mật khẩu cũng mất.
 */
function PasswordField() {
  const form = Form.useFormInstance<CustomerFormValues>();
  const { message } = App.useApp();
  const [visible, setVisible] = useState(false);

  const fill = () => {
    form.setFields([{ name: 'password', value: generatePassword(), errors: [] }]);
    setVisible(true);
  };

  const copy = () => {
    const password: unknown = form.getFieldValue('password');
    if (typeof password !== 'string' || password === '') {
      void message.warning('Chưa có mật khẩu để sao chép.');
      return;
    }
    if (!navigator.clipboard) {
      void message.error(COPY_FAILED_MESSAGE);
      return;
    }
    navigator.clipboard.writeText(password).then(
      () => void message.success('Đã sao chép mật khẩu.'),
      () => void message.error(COPY_FAILED_MESSAGE),
    );
  };

  return (
    <Form.Item label="Mật khẩu" htmlFor={PASSWORD_INPUT_ID} required>
      <Space.Compact style={{ width: '100%' }}>
        <Form.Item name="password" noStyle rules={[zodRule(shape.password)]}>
          <Input.Password
            autoComplete="new-password"
            visibilityToggle={{ visible, onVisibleChange: setVisible }}
          />
        </Form.Item>
        <Button onClick={fill}>Tạo ngẫu nhiên</Button>
        <Button onClick={copy}>Sao chép</Button>
      </Space.Compact>
    </Form.Item>
  );
}

export interface CustomerCreateDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Drawer Tạo khách, phần Thông tin (UX 3.4 mục 1, 3). Kiểm tra từng ô bằng schema dùng chung với
 * API. Tạo xong thì về trang chi tiết của khách mới (Story 2.8 đổi riêng trường hợp "Chờ thanh
 * toán" sang mở Modal QR). Phần Kích hoạt do Story 2.7, 2.9, 2.10 thêm vào; tới lúc đó khách mới
 * luôn chờ thanh toán.
 */
export function CustomerCreateDrawer({ open, onClose }: CustomerCreateDrawerProps) {
  const [form] = Form.useForm<CustomerFormValues>();
  const create = useCreateCustomer();
  const { message } = App.useApp();
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      form.resetFields();
    }
  }, [open, form]);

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

  const submit = (values: CustomerFormValues) => {
    create.mutate(values, {
      onSuccess: (created) => {
        void message.success(CREATED_MESSAGE);
        onClose();
        navigate(`/customers/${created.id}`);
      },
      onError: showError,
    });
  };

  return (
    <Drawer
      title={CREATE_CUSTOMER_TITLE}
      open={open}
      onClose={onClose}
      size={DRAWER_WIDTH}
      destroyOnHidden
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={create.isPending} onClick={() => form.submit()}>
            {CREATE_CUSTOMER_TITLE}
          </Button>
        </Space>
      }
    >
      <Form<CustomerFormValues> form={form} layout="vertical" name={FORM_NAME} onFinish={submit}>
        <Form.Item label="Họ tên" name="fullName" required rules={[zodRule(shape.fullName)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Username" name="username" required rules={[zodRule(shape.username)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <PasswordField />
        <Form.Item label="Số điện thoại" name="phone" rules={[zodRule(shape.phone)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Email" name="email" rules={[zodRule(shape.email)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Ghi chú" name="note" rules={[zodRule(shape.note)]}>
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item
          label="Số máy tối đa"
          name="maxDevices"
          extra={MAX_DEVICES_HELP}
          rules={[zodRule(shape.maxDevices)]}
        >
          <InputNumber
            min={1}
            max={PLAN_MAX_DEVICES_MAX}
            precision={0}
            placeholder="Theo cấu hình"
            style={{ width: '100%' }}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
