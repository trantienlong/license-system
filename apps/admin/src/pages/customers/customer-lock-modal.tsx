import {
  CUSTOMER_LOCK_REASON_MAX_LENGTH,
  customerLockSchema,
  type CustomerLockInput,
} from '@license-system/shared';
import { App, Form, Input, Modal } from 'antd';
import { useLockCustomer } from '../../api/customers';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';

const LOCKED_MESSAGE = 'Đã khóa khách.';

export interface CustomerLockModalProps {
  customer: { id: string; fullName: string };
  onClose: () => void;
}

/**
 * Modal Khóa khách (FR-25): ô Lý do bắt buộc, kiểm tra bằng schema dùng chung với API. Trang chỉ
 * render modal khi mở và gỡ nó khi đóng, nên ô Lý do luôn bắt đầu trống.
 */
export function CustomerLockModal({ customer, onClose }: CustomerLockModalProps) {
  const [form] = Form.useForm<CustomerLockInput>();
  const lock = useLockCustomer();
  const { message } = App.useApp();

  const submit = (values: CustomerLockInput) => {
    lock.mutate(
      { id: customer.id, input: values },
      {
        onSuccess: () => {
          void message.success(LOCKED_MESSAGE);
          onClose();
        },
        onError: (err) => {
          const reason = apiFieldErrors(err).find(({ field }) => field === 'reason');
          if (reason) {
            form.setFields([{ name: 'reason', errors: [reason.message] }]);
          }
          void message.error(apiErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open
      title={`Khóa khách ${customer.fullName}`}
      okText="Khóa"
      okButtonProps={{ danger: true, loading: lock.isPending }}
      cancelText="Hủy"
      onOk={() => form.submit()}
      onCancel={onClose}
      maskClosable={false}
    >
      <Form<CustomerLockInput> form={form} layout="vertical" name="customer-lock" onFinish={submit}>
        <Form.Item
          label="Lý do"
          name="reason"
          required
          extra="Phần mềm của khách báo bị khóa kèm lý do này."
          rules={[zodRule(customerLockSchema.shape.reason)]}
        >
          <Input.TextArea rows={3} maxLength={CUSTOMER_LOCK_REASON_MAX_LENGTH} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
