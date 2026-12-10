import {
  ERROR_MESSAGES,
  ErrorCode,
  PLAN_MAX_DEVICES_MAX,
  customerUpdateSchema,
  type CustomerDetail,
  type CustomerUpdateInput,
} from '@license-system/shared';
import { App, Button, Drawer, Form, Input, InputNumber, Space } from 'antd';
import { useEffect } from 'react';
import { useUpdateCustomer } from '../../api/customers';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';

const { shape } = customerUpdateSchema;

export const EDIT_CUSTOMER_TITLE = 'Sửa thông tin khách';
const SAVED_MESSAGE = 'Đã lưu thông tin khách.';
const DRAWER_WIDTH = 560;

/** Giá trị của form: sáu trường sửa được (ô trống của antd là `''` hoặc `null`). */
type CustomerEditValues = CustomerUpdateInput;

function toFormValues(customer: CustomerDetail): CustomerEditValues {
  return {
    fullName: customer.fullName,
    username: customer.username,
    phone: customer.phone ?? '',
    email: customer.email ?? '',
    note: customer.note ?? '',
    maxDevices: customer.maxDevices,
  };
}

export interface CustomerEditDrawerProps {
  open: boolean;
  customer: CustomerDetail;
  onClose: () => void;
}

/**
 * Drawer "Sửa thông tin khách" (UX 3.5 tab Thông tin, FR-24): sáu trường sửa được, điền sẵn giá
 * trị hiện tại, kiểm tra từng ô bằng schema dùng chung với API. Mã, hạn, người tạo, người phụ
 * trách không sửa ở đây; mật khẩu đổi bằng Reset mật khẩu.
 */
export function CustomerEditDrawer({ open, customer, onClose }: CustomerEditDrawerProps) {
  const [form] = Form.useForm<CustomerEditValues>();
  const update = useUpdateCustomer();
  const { message } = App.useApp();

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(toFormValues(customer));
    }
    // Chỉ điền lại khi mở Drawer, không điền đè lúc đang sửa khi chi tiết tải lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const submit = (values: CustomerEditValues) => {
    const { fullName, username, phone, email, note, maxDevices } = values;
    update.mutate(
      { id: customer.id, input: { fullName, username, phone, email, note, maxDevices } },
      {
        onSuccess: () => {
          void message.success(SAVED_MESSAGE);
          onClose();
        },
        onError: showError,
      },
    );
  };

  return (
    <Drawer
      title={EDIT_CUSTOMER_TITLE}
      open={open}
      onClose={onClose}
      size={DRAWER_WIDTH}
      destroyOnHidden
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={update.isPending} onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form<CustomerEditValues>
        form={form}
        layout="vertical"
        name="customer-edit"
        onFinish={submit}
      >
        <Form.Item label="Họ tên" name="fullName" required rules={[zodRule(shape.fullName)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Username" name="username" required rules={[zodRule(shape.username)]}>
          <Input autoComplete="off" />
        </Form.Item>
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
          required
          rules={[zodRule(shape.maxDevices)]}
        >
          <InputNumber min={1} max={PLAN_MAX_DEVICES_MAX} precision={0} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
