import {
  CustomerActivation,
  ERROR_MESSAGES,
  ErrorCode,
  OrderStatus,
  PLAN_MAX_DEVICES_MAX,
  customerCreateSchema,
  type CustomerCreateInput,
  type OrderQuoteResult,
} from '@license-system/shared';
import { App, Button, Divider, Drawer, Form, Input, InputNumber, Radio, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateCustomer, useTrialDays, type CreateCustomerVariables } from '../../api/customers';
import { PaymentFields } from '../../components/payment-fields';
import { QrModal } from '../../components/qr-modal';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { discountErrorMessage } from '../../utils/discount-error';
import { generatePassword } from '../../utils/generate-password';
import {
  applyPaymentError,
  paymentFromForm,
  type PaymentFormValues,
} from '../../utils/payment-form';
import { zodRule } from '../../utils/zod-rule';
import { OrderTermsFields } from './order-terms-fields';

const { shape } = customerCreateSchema;

export const CREATE_CUSTOMER_TITLE = 'Tạo khách';
const CREATED_MESSAGE = 'Đã tạo khách.';
const DRAWER_WIDTH = 560;
const FORM_NAME = 'customer-create';
/** id antd đặt cho ô mật khẩu (`<tên form>_<tên trường>`), để nhãn trỏ đúng ô. */
const PASSWORD_INPUT_ID = `${FORM_NAME}_password`;
const MAX_DEVICES_HELP = 'Để trống để dùng số máy mặc định trong Cấu hình.';
const COPY_FAILED_MESSAGE = 'Không sao chép được. Chọn mật khẩu rồi sao chép thủ công.';

/**
 * Chế độ kích hoạt có đơn của phần 2 (FR-21, UX 3.4): "Chờ thanh toán" (Story 2.7), "Kích hoạt
 * ngay" (Story 2.9). Lựa chọn thứ ba "Dùng thử {trialDays} ngày" (Story 2.10) dựng trong Drawer vì
 * nhãn theo `GET /customers/trial-days`.
 */
const ORDER_ACTIVATION_OPTIONS = [
  { value: CustomerActivation.PENDING, label: 'Chờ thanh toán' },
  { value: CustomerActivation.ACTIVATE_NOW, label: 'Kích hoạt ngay' },
];

/** Nhãn lựa chọn dùng thử: "Dùng thử 3 ngày"; chưa tải được số ngày thì "Dùng thử". */
function trialLabel(trialDays: number | undefined): string {
  return trialDays === undefined ? 'Dùng thử' : `Dùng thử ${trialDays} ngày`;
}

/**
 * Giá trị của form: như body tạo khách (ô trống của antd là `undefined` hoặc `null`), riêng các ô
 * "đã thu" (ngày nhận `Dayjs`, ảnh biên lai) đọc qua `paymentFromForm`.
 */
type CustomerFormValues = Omit<CustomerCreateInput, 'payment'> & PaymentFormValues;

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
 * Drawer Tạo khách (UX 3.4): phần 1 Thông tin, phần 2 Kích hoạt ("Chờ thanh toán" / "Kích hoạt
 * ngay": gói hoặc tự nhập thời hạn, mã giảm giá, dòng tổng theo báo giá; "Kích hoạt ngay" thêm các ô
 * đã thu, số tiền điền sẵn bằng số phải trả; "Dùng thử N ngày": không có ô đơn nào). Kiểm tra từng ô
 * bằng schema dùng chung với API; gửi `activation` + `order` ("Kích hoạt ngay" thêm `payment`, gửi
 * multipart kèm ảnh biên lai; "Dùng thử" chỉ gửi `activation`, JSON), API tạo khách, đơn (và xác
 * nhận) trong một transaction. Tạo xong: có đơn chờ ("Chờ thanh toán") thì đóng Drawer, mở Modal QR
 * của đơn và ở lại trang đang mở (UX 3.4 bước 3); đơn đã thu hoặc không có đơn (dùng thử) thì về
 * trang chi tiết của khách mới.
 */
export function CustomerCreateDrawer({ open, onClose }: CustomerCreateDrawerProps) {
  const [form] = Form.useForm<CustomerFormValues>();
  const create = useCreateCustomer();
  const { message } = App.useApp();
  const navigate = useNavigate();
  /** Đơn chờ vừa tạo đang hiện Modal QR; null khi Modal đóng. */
  const [qrOrderId, setQrOrderId] = useState<string | null>(null);
  const [quote, setQuote] = useState<OrderQuoteResult | undefined>();
  const activation = Form.useWatch('activation', form);
  const trialDays = useTrialDays().data?.trialDays;
  const activationOptions = [
    ...ORDER_ACTIVATION_OPTIONS,
    { value: CustomerActivation.TRIAL, label: trialLabel(trialDays) },
  ];
  // Chặn lần gửi thứ hai khi lần đầu chưa xong (bấm đúp).
  const sending = useRef(false);

  useEffect(() => {
    if (open) {
      form.resetFields();
    }
  }, [open, form]);

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
    const code = apiErrorCode(err);
    if (code === ErrorCode.USERNAME_TAKEN) {
      form.setFields([{ name: 'username', errors: [ERROR_MESSAGES.USERNAME_TAKEN] }]);
      return;
    }
    if (code === ErrorCode.DISCOUNT_INVALID) {
      form.setFields([{ name: ['order', 'discountCode'], errors: [discountErrorMessage(err)] }]);
      return;
    }
    // Thiếu / quá cỡ ảnh biên lai, mã hết lượt lúc xác nhận: lỗi dưới ô, Drawer còn mở.
    if (code !== ErrorCode.VALIDATION_ERROR && applyPaymentError(form, err, '')) {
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
    if (sending.current) {
      return;
    }
    sending.current = true;
    // `receiptImage` (danh sách file của Upload) bị `customerCreateSchema` bỏ khi gửi.
    let variables: CreateCustomerVariables = { input: { ...values, payment: undefined } };
    if (values.activation === CustomerActivation.ACTIVATE_NOW) {
      const { payment, receiptImage } = paymentFromForm(values);
      variables = { input: { ...values, payment }, receiptImage };
    }
    // Dùng thử không có đơn: bỏ điều khoản đơn còn giữ trong form từ lựa chọn trước.
    if (values.activation === CustomerActivation.TRIAL) {
      variables = { input: { ...values, order: undefined, payment: undefined } };
    }
    create.mutate(variables, {
      onSettled: () => {
        sending.current = false;
      },
      onSuccess: (created) => {
        void message.success(CREATED_MESSAGE);
        onClose();
        // Chỉ đơn chờ ("Chờ thanh toán") mới có QR; đơn đã thu (Story 2.9) về trang chi tiết.
        if (created.order?.status === OrderStatus.PENDING) {
          setQrOrderId(created.order.id);
        } else {
          navigate(`/customers/${created.id}`);
        }
      },
      onError: showError,
    });
  };

  // Modal QR nằm ngoài Drawer: Drawer `destroyOnHidden` gỡ nội dung khi đóng.
  return (
    <>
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
          <Divider />
          <Form.Item
            label="Kích hoạt"
            name="activation"
            initialValue={CustomerActivation.PENDING}
            rules={[zodRule(shape.activation)]}
          >
            <Radio.Group optionType="button" options={activationOptions} />
          </Form.Item>
          {activation !== CustomerActivation.TRIAL && <OrderTermsFields onQuoteChange={setQuote} />}
          {activation === CustomerActivation.ACTIVATE_NOW && (
            <PaymentFields defaultAmount={quote?.amountDue} />
          )}
        </Form>
      </Drawer>
      <QrModal orderId={qrOrderId} onClose={() => setQrOrderId(null)} />
    </>
  );
}
