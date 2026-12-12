import { REASON_MAX_LENGTH, orderVoidSchema, type OrderListItem } from '@license-system/shared';
import { App, Button, Form, Input, Modal, Space, Typography } from 'antd';
import { useRef } from 'react';
import { useVoidOrder } from '../api/orders';
import { apiErrorMessage, apiFieldErrors } from '../utils/api-error';
import { formatVnDate } from '../utils/vn-time';
import { zodRule } from '../utils/zod-rule';

const { Paragraph } = Typography;

const VOIDED_MESSAGE = 'Đã hủy giao dịch.';
export const VOID_BUTTON = 'Hủy giao dịch';

interface VoidValues {
  reason?: string;
}

export interface OrderVoidModalProps {
  order: Pick<OrderListItem, 'id' | 'transferCode' | 'prevExpiresAt'>;
  onClose: () => void;
}

/**
 * Hộp Hủy giao dịch (void) một đơn hoàn tất (Story 2.11, FR-48, chỉ ADMIN): khách trở về hạn trước
 * khi xác nhận đơn, ô Lý do bắt buộc (kiểm bằng schema dùng chung với API). Lỗi của ô lý do hiện dưới
 * ô; lỗi khác (ví dụ 409 `VOID_NOT_LATEST`: không phải đơn hoàn tất mới nhất) hiện bằng
 * `message.error`, hộp vẫn mở. Nút bị khóa khi đang gửi. Nơi gọi render khi mở và gỡ khi đóng.
 */
export function OrderVoidModal({ order, onClose }: OrderVoidModalProps) {
  const [form] = Form.useForm<VoidValues>();
  const voidOrder = useVoidOrder();
  const { message } = App.useApp();
  // Chặn lần gửi thứ hai khi lần đầu chưa xong (bấm đúp).
  const sending = useRef(false);

  const submit = ({ reason }: VoidValues) => {
    // Rule của ô đã chặn lý do trống: tới đây luôn có lý do.
    if (reason === undefined || sending.current) {
      return;
    }
    sending.current = true;
    voidOrder.mutate(
      { id: order.id, input: { reason } },
      {
        onSuccess: () => {
          void message.success(VOIDED_MESSAGE);
          onClose();
        },
        onError: (err) => {
          const reasonError = apiFieldErrors(err).find(({ field }) => field === 'reason');
          if (reasonError) {
            form.setFields([{ name: 'reason', errors: [reasonError.message] }]);
            return;
          }
          void message.error(apiErrorMessage(err));
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  const prev = order.prevExpiresAt === null ? 'chưa kích hoạt' : formatVnDate(order.prevExpiresAt);

  return (
    <Modal
      open
      title={`Hủy giao dịch ${order.transferCode}`}
      onCancel={onClose}
      mask={{ closable: false }}
      footer={
        <Space>
          <Button onClick={onClose}>Đóng</Button>
          <Button type="primary" danger loading={voidOrder.isPending} onClick={() => form.submit()}>
            {VOID_BUTTON}
          </Button>
        </Space>
      }
    >
      <Paragraph>{`Khách trở về hạn ${prev}.`}</Paragraph>
      <Form<VoidValues> form={form} layout="vertical" name="order-void" onFinish={submit}>
        <Form.Item
          label="Lý do"
          name="reason"
          required
          rules={[zodRule(orderVoidSchema.shape.reason)]}
        >
          <Input.TextArea rows={3} maxLength={REASON_MAX_LENGTH} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
