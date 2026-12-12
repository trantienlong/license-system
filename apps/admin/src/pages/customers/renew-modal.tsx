import {
  ErrorCode,
  type CustomerDetail,
  type OrderQuoteResult,
  type OrderTermsInput,
  type PlanItem,
} from '@license-system/shared';
import { App, Button, Form, Modal, Radio, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useCreateConfirmedOrder, useCreateOrder } from '../../api/orders';
import { usePlans } from '../../api/plans';
import { OrderSummary } from '../../components/order-summary';
import { PaymentFields } from '../../components/payment-fields';
import { QrModal } from '../../components/qr-modal';
import { apiErrorCode, apiErrorMessage } from '../../utils/api-error';
import { discountErrorMessage } from '../../utils/discount-error';
import {
  applyPaymentError,
  confirmButtonText,
  paymentFromForm,
  termsLabel,
  type PaymentFormValues,
} from '../../utils/payment-form';
import { OrderTermsFields } from './order-terms-fields';

export const RENEW_TITLE = 'Gia hạn';
const RENEWED_MESSAGE = 'Đã gia hạn.';
const ORDER_CREATED_MESSAGE = 'Đã tạo đơn chờ thanh toán.';
const PENDING_BUTTON = 'Tạo đơn chờ thanh toán';
const MODAL_WIDTH = 560;
const PLAN_FIELD = ['order', 'planId'] as ['order', 'planId'];

/** Hành động của RenewModal (UX 3.6). */
const RenewAction = { PENDING: 'PENDING', CONFIRM: 'CONFIRM' } as const;
type RenewAction = (typeof RenewAction)[keyof typeof RenewAction];

const ACTION_OPTIONS = [
  { value: RenewAction.PENDING, label: 'Tạo đơn chờ thanh toán' },
  { value: RenewAction.CONFIRM, label: 'Đã nhận tiền, gia hạn ngay' },
];

interface RenewFormValues extends PaymentFormValues {
  order?: OrderTermsInput;
  action?: RenewAction;
}

/** Tên gói đã chọn, hoặc thời hạn tự nhập ("15 ngày"); null khi điều khoản chưa đủ. */
function orderTermsLabel(
  order: OrderTermsInput | undefined,
  plans: readonly Pick<PlanItem, 'id' | 'name'>[],
): string | null {
  if (order?.planId) {
    return plans.find((plan) => plan.id === order.planId)?.name ?? null;
  }
  if (order?.durationValue && order.durationUnit) {
    return termsLabel(null, {
      durationValue: order.durationValue,
      durationUnit: order.durationUnit,
    });
  }
  return null;
}

export interface RenewModalProps {
  /**
   * `firstActivatedAt` null: đơn sẽ là `NEW` (FR-57), nút nói "kích hoạt", kể cả khách dùng thử đã
   * có hạn (Story 2.10).
   */
  customer: Pick<CustomerDetail, 'id' | 'code' | 'fullName' | 'firstActivatedAt'>;
  open: boolean;
  onClose: () => void;
}

/**
 * Modal Gia hạn của một khách (UX 3.6, FR-40, FR-45; Story 2.9): chọn gói (chọn sẵn gói gia hạn mặc
 * định đang bán) hoặc tự nhập thời hạn, mã giảm giá, rồi "Tạo đơn chờ thanh toán" (đóng, mở Modal QR
 * của đơn) hoặc "Đã nhận tiền, gia hạn ngay" (Gia hạn nhanh: tóm tắt khách, gói, tiền, hạn hiện tại
 * → hạn mới theo báo giá, các ô đã thu; một `POST /orders?confirm=true`). Nút chính khóa khi đang
 * gửi, không gửi hai lần.
 */
export function RenewModal({ customer, open, onClose }: RenewModalProps) {
  const [form] = Form.useForm<RenewFormValues>();
  const plans = usePlans();
  const createOrder = useCreateOrder();
  const createConfirmed = useCreateConfirmedOrder();
  const { message } = App.useApp();
  const [quote, setQuote] = useState<OrderQuoteResult | undefined>();
  /** Đơn chờ vừa tạo đang hiện Modal QR; null khi Modal QR đóng. */
  const [qrOrderId, setQrOrderId] = useState<string | null>(null);
  const action = Form.useWatch('action', form) ?? RenewAction.PENDING;
  const amount = Form.useWatch(['payment', 'amountReceived'], form);
  const order = Form.useWatch<OrderTermsInput | undefined>(['order'], form);
  // Chặn lần gửi thứ hai khi lần đầu chưa xong (bấm đúp).
  const sending = useRef(false);

  const activePlans = (plans.data ?? []).filter((plan) => plan.isActive);
  const defaultPlanId = activePlans.find((plan) => plan.isDefaultRenewal)?.id;

  useEffect(() => {
    if (open) {
      form.resetFields();
    }
  }, [open, form]);

  // Chọn sẵn gói gia hạn mặc định khi danh sách gói tải xong và ô Gói còn trống.
  useEffect(() => {
    if (open && defaultPlanId !== undefined && form.getFieldValue(PLAN_FIELD) === undefined) {
      form.setFieldValue(PLAN_FIELD, defaultPlanId);
    }
  }, [open, defaultPlanId, form]);

  const showError = (err: unknown) => {
    if (apiErrorCode(err) === ErrorCode.DISCOUNT_INVALID) {
      form.setFields([{ name: ['order', 'discountCode'], errors: [discountErrorMessage(err)] }]);
      return;
    }
    // Lỗi trường của `POST /orders` không có tiền tố `order.` (trừ `payment.*`).
    if (!applyPaymentError(form, err, 'order.')) {
      void message.error(apiErrorMessage(err));
    }
  };

  const confirming = action === RenewAction.CONFIRM;
  const summaryTerms = orderTermsLabel(order, activePlans);
  // Gia hạn ngay chỉ gửi khi khối tóm tắt đang hiện (UX 3.6): đang báo giá lại thì chờ.
  const summaryMissing = confirming && (quote === undefined || summaryTerms === null);

  const submit = (values: RenewFormValues) => {
    if (sending.current || (values.action === RenewAction.CONFIRM && summaryMissing)) {
      return;
    }
    sending.current = true;
    const settle = () => {
      sending.current = false;
    };
    const terms = { customerId: customer.id, ...values.order };
    if (values.action === RenewAction.CONFIRM) {
      const { payment, receiptImage } = paymentFromForm(values);
      createConfirmed.mutate(
        { input: { ...terms, payment }, receiptImage },
        {
          onSuccess: () => {
            void message.success(RENEWED_MESSAGE);
            onClose();
          },
          onError: showError,
          onSettled: settle,
        },
      );
      return;
    }
    createOrder.mutate(terms, {
      onSuccess: (created) => {
        void message.success(ORDER_CREATED_MESSAGE);
        onClose();
        setQrOrderId(created.id);
      },
      onError: showError,
      onSettled: settle,
    });
  };

  // Modal QR nằm ngoài Modal Gia hạn: Modal `destroyOnHidden` gỡ nội dung khi đóng.
  return (
    <>
      <Modal
        open={open}
        title={RENEW_TITLE}
        onCancel={onClose}
        width={MODAL_WIDTH}
        destroyOnHidden
        footer={
          <Space>
            <Button onClick={onClose}>Hủy</Button>
            <Button
              type="primary"
              loading={createOrder.isPending || createConfirmed.isPending}
              disabled={summaryMissing}
              onClick={() => form.submit()}
            >
              {confirming
                ? confirmButtonText(amount ?? quote?.amountDue, customer.firstActivatedAt === null)
                : PENDING_BUTTON}
            </Button>
          </Space>
        }
      >
        <Form<RenewFormValues> form={form} layout="vertical" name="renew" onFinish={submit}>
          <OrderTermsFields customerId={customer.id} onQuoteChange={setQuote} />
          <Form.Item label="Hành động" name="action" initialValue={RenewAction.PENDING}>
            <Radio.Group options={ACTION_OPTIONS} />
          </Form.Item>
          {confirming && (
            <>
              {quote && summaryTerms !== null && (
                <OrderSummary
                  customerName={customer.fullName}
                  customerCode={customer.code}
                  termsLabel={summaryTerms}
                  listPrice={quote.listPrice}
                  discountAmount={quote.discountAmount}
                  amountReceived={amount ?? quote.amountDue}
                  prevExpiresAt={quote.prevExpiresAt}
                  newExpiresAt={quote.newExpiresAt}
                />
              )}
              <PaymentFields defaultAmount={quote?.amountDue} />
            </>
          )}
        </Form>
      </Modal>
      <QrModal orderId={qrOrderId} onClose={() => setQrOrderId(null)} />
    </>
  );
}
