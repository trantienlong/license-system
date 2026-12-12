import { REASON_MAX_LENGTH, customerSetExpirySchema } from '@license-system/shared';
import { App, DatePicker, Form, Input, Modal } from 'antd';
import type { Dayjs } from 'dayjs';
import { useSetCustomerExpiry } from '../../api/customers';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { vnDay } from '../../utils/vn-time';
import { zodRule } from '../../utils/zod-rule';

const SAVED_MESSAGE = 'Đã đặt hạn mới.';
const DATE_FORMAT = 'DD/MM/YYYY';
/** Trường của body mà lỗi API được gắn vào ô tương ứng. */
const FORM_FIELDS = ['expiryDate', 'reason'] as const;
type FormField = (typeof FORM_FIELDS)[number];

interface SetExpiryValues {
  expiryDate?: Dayjs | null;
  reason?: string;
}

export interface CustomerSetExpiryModalProps {
  customer: { id: string; fullName: string; expiresAt: string | null };
  onClose: () => void;
}

function isFormField(field: string): field is FormField {
  return (FORM_FIELDS as readonly string[]).includes(field);
}

/**
 * Modal Đặt hạn tùy chỉnh (Story 2.11, FR-47, UX 3.5, chỉ ADMIN): chọn ngày (không chọn giờ, chọn
 * được ngày đã qua), điền sẵn hạn hiện tại theo giờ VN; dưới ô hiện "Hết hạn lúc 23:59:59 ngày …";
 * ô Lý do bắt buộc, kiểm bằng schema dùng chung với API. Nơi gọi render modal khi mở và gỡ khi đóng.
 */
export function CustomerSetExpiryModal({ customer, onClose }: CustomerSetExpiryModalProps) {
  const [form] = Form.useForm<SetExpiryValues>();
  const setExpiry = useSetCustomerExpiry();
  const { message } = App.useApp();
  const day = Form.useWatch('expiryDate', form);

  const submit = ({ expiryDate, reason }: SetExpiryValues) => {
    // Các rule của ô đã chặn ô trống: tới đây luôn có ngày và lý do.
    if (!expiryDate || reason === undefined) {
      return;
    }
    setExpiry.mutate(
      { id: customer.id, input: { expiryDate: expiryDate.format('YYYY-MM-DD'), reason } },
      {
        onSuccess: () => {
          void message.success(SAVED_MESSAGE);
          onClose();
        },
        onError: (err) => {
          const fields = apiFieldErrors(err).flatMap(({ field, message: text }) =>
            isFormField(field) ? [{ name: field, errors: [text] }] : [],
          );
          if (fields.length === 0) {
            void message.error(apiErrorMessage(err));
            return;
          }
          form.setFields(fields);
        },
      },
    );
  };

  return (
    <Modal
      open
      title={`Đặt hạn tùy chỉnh cho ${customer.fullName}`}
      okText="Lưu"
      okButtonProps={{ loading: setExpiry.isPending }}
      cancelText="Hủy"
      onOk={() => form.submit()}
      onCancel={onClose}
      mask={{ closable: false }}
    >
      <Form<SetExpiryValues>
        form={form}
        layout="vertical"
        name="customer-set-expiry"
        onFinish={submit}
        initialValues={{
          expiryDate: customer.expiresAt === null ? undefined : vnDay(customer.expiresAt),
        }}
      >
        <Form.Item
          label="Ngày hết hạn"
          name="expiryDate"
          required
          rules={[{ required: true, message: 'Chọn ngày hết hạn.' }]}
          extra={day ? `Hết hạn lúc 23:59:59 ngày ${day.format(DATE_FORMAT)}` : undefined}
        >
          <DatePicker format={DATE_FORMAT} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="Lý do"
          name="reason"
          required
          rules={[zodRule(customerSetExpirySchema.shape.reason)]}
        >
          <Input.TextArea rows={3} maxLength={REASON_MAX_LENGTH} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
