import { OrderType, type OrderItem } from '@license-system/shared';
import { Alert, App, Button, Flex, Form, Modal, Space, Spin } from 'antd';
import { useEffect, useRef } from 'react';
import { useConfirmOrder, useOrderConfirmPreview } from '../api/orders';
import { apiErrorMessage } from '../utils/api-error';
import {
  applyPaymentError,
  confirmButtonText,
  paymentFromForm,
  termsLabel,
  type PaymentFormValues,
} from '../utils/payment-form';
import { OrderSummary } from './order-summary';
import { PaymentFields } from './payment-fields';

export const ORDER_CONFIRM_TITLE = 'Xác nhận đã thu';
const CONFIRMED_MESSAGE = 'Đã xác nhận đã thu.';

export interface OrderConfirmModalProps {
  /** Đơn chờ cần xác nhận; `null` thì hộp đóng và không gọi API. */
  orderId: string | null;
  onClose: () => void;
  /** Gọi sau khi xác nhận thành công (hộp tự đóng bằng `onClose`). */
  onConfirmed?: (order: OrderItem) => void;
}

/**
 * Hộp xác nhận đã thu một đơn chờ (Story 2.9, UX 1 nguyên tắc 1): tóm tắt khách, gói, tiền, hạn
 * hiện tại → hạn mới theo `GET /orders/:id/confirm-preview`, các ô "đã thu" (số tiền điền sẵn bằng
 * số phải trả), nút chính "Xác nhận đã thu {số tiền} & kích hoạt / gia hạn". Lỗi của từng ô (thiếu
 * ảnh biên lai, ảnh quá lớn, ngày nhận) hiện dưới ô, hộp còn mở.
 */
export function OrderConfirmModal({ orderId, onClose, onConfirmed }: OrderConfirmModalProps) {
  const [form] = Form.useForm<PaymentFormValues>();
  const preview = useOrderConfirmPreview(orderId);
  const confirm = useConfirmOrder();
  const { message } = App.useApp();
  const amount = Form.useWatch(['payment', 'amountReceived'], form);
  // Chặn lần gửi thứ hai khi lần đầu chưa xong (bấm đúp).
  const sending = useRef(false);

  // Mỗi lần mở cho một đơn: các ô về mặc định (số tiền điền lại theo số phải trả).
  useEffect(() => {
    if (orderId !== null) {
      form.resetFields();
    }
  }, [orderId, form]);

  const submit = (values: PaymentFormValues) => {
    if (orderId === null || sending.current) {
      return;
    }
    sending.current = true;
    confirm.mutate(
      { id: orderId, ...paymentFromForm(values) },
      {
        onSuccess: (order) => {
          void message.success(CONFIRMED_MESSAGE);
          onConfirmed?.(order);
          onClose();
        },
        onError: (err) => {
          if (!applyPaymentError(form, err, 'payment.')) {
            void message.error(apiErrorMessage(err));
          }
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  const data = preview.data;
  let summary;
  if (preview.isError) {
    summary = <Alert type="error" showIcon title={apiErrorMessage(preview.error)} />;
  } else if (!data) {
    summary = (
      <Flex justify="center" style={{ padding: 24 }}>
        <Spin />
      </Flex>
    );
  } else {
    summary = (
      <OrderSummary
        customerName={data.customer.fullName}
        customerCode={data.customer.code}
        termsLabel={termsLabel(data.planName, data)}
        listPrice={data.listPrice}
        discountAmount={data.discountAmount}
        amountReceived={amount ?? data.amountDue}
        prevExpiresAt={data.prevExpiresAt}
        newExpiresAt={data.newExpiresAt}
      />
    );
  }

  return (
    <Modal
      open={orderId !== null}
      title={ORDER_CONFIRM_TITLE}
      onCancel={onClose}
      destroyOnHidden
      footer={
        <Space>
          <Button onClick={onClose}>Hủy</Button>
          <Button
            type="primary"
            loading={confirm.isPending}
            disabled={!data || preview.isError}
            onClick={() => form.submit()}
          >
            {confirmButtonText(amount ?? data?.amountDue, data?.type === OrderType.NEW)}
          </Button>
        </Space>
      }
    >
      {summary}
      <Form<PaymentFormValues> form={form} layout="vertical" name="order-confirm" onFinish={submit}>
        {data && !preview.isError && <PaymentFields defaultAmount={data.amountDue} />}
      </Form>
    </Modal>
  );
}
