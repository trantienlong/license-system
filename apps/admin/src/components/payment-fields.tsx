import {
  PAYMENT_METHOD_LABELS,
  PLAN_PRICE_MAX,
  PaymentMethod,
  RECEIPT_IMAGE_MAX_BYTES,
  RECEIPT_IMAGE_TOO_LARGE_MESSAGE,
  orderPaymentSchema,
} from '@license-system/shared';
import { Button, DatePicker, Form, InputNumber, Radio, Upload, type UploadFile } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect } from 'react';
import { RECEIPT_IMAGE_FIELD } from '../api/form-data';
import { vnDay } from '../utils/vn-time';
import { zodRule } from '../utils/zod-rule';

const { shape } = orderPaymentSchema;

const AMOUNT_FIELD = ['payment', 'amountReceived'];
const METHOD_OPTIONS = Object.values(PaymentMethod).map((method) => ({
  value: method,
  label: PAYMENT_METHOD_LABELS[method],
}));
/** Loại ảnh biên lai API nhận (Story 2.9). */
const RECEIPT_ACCEPT = 'image/jpeg,image/png,image/webp';

/** Không chọn được ngày sau hôm nay theo giờ VN (API từ chối `paidAt` từ 00:00 VN ngày mai). */
function afterToday(current: Dayjs): boolean {
  return current.isAfter(vnDay(new Date()), 'day');
}

/** Upload antd gửi sự kiện `{ fileList }`; form giữ danh sách file. */
function fileListOf(event: { fileList: UploadFile[] } | UploadFile[]): UploadFile[] {
  return Array.isArray(event) ? event : event.fileList;
}

export interface PaymentFieldsProps {
  /** Số "Phải trả": điền sẵn vào ô Số tiền thực nhận khi người dùng chưa sửa ô đó. */
  defaultAmount?: number;
}

/**
 * Các ô "đã thu" (Story 2.9, UX 3.4, 3.6) trong một form antd: Số tiền thực nhận (₫), Ngày nhận
 * (mặc định bây giờ, không chọn được ngày sau hôm nay), Phương thức (Chuyển khoản / Tiền mặt), Ảnh
 * biên lai (JPEG, PNG, WebP, tối đa 5 MB; chỉ chọn, gửi cùng form). Ô nằm dưới `payment`, ảnh ở
 * `receiptImage`; đọc giá trị bằng `paymentFromForm`.
 */
export function PaymentFields({ defaultAmount }: PaymentFieldsProps) {
  const form = Form.useFormInstance();

  useEffect(() => {
    if (defaultAmount !== undefined && !form.isFieldTouched(AMOUNT_FIELD)) {
      // `setFields` không đánh dấu ô đã chạm (`setFieldValue` thì có): báo giá đổi thì điền lại.
      form.setFields([{ name: AMOUNT_FIELD, value: defaultAmount }]);
    }
  }, [defaultAmount, form]);

  return (
    <>
      <Form.Item
        label="Số tiền thực nhận"
        name={AMOUNT_FIELD}
        required
        rules={[
          { required: true, message: 'Nhập số tiền thực nhận.' },
          zodRule(shape.amountReceived),
        ]}
      >
        <InputNumber
          min={0}
          max={PLAN_PRICE_MAX}
          precision={0}
          suffix="₫"
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item
        label="Ngày nhận"
        name={['payment', 'paidAt']}
        initialValue={dayjs()}
        rules={[{ required: true, message: 'Chọn ngày nhận.' }]}
      >
        <DatePicker
          showTime={{ format: 'HH:mm' }}
          format="DD/MM/YYYY HH:mm"
          disabledDate={afterToday}
          allowClear={false}
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item
        label="Phương thức"
        name={['payment', 'paymentMethod']}
        initialValue={PaymentMethod.BANK_TRANSFER}
        rules={[zodRule(shape.paymentMethod)]}
      >
        <Radio.Group options={METHOD_OPTIONS} />
      </Form.Item>
      <Form.Item
        label="Ảnh biên lai"
        name={RECEIPT_IMAGE_FIELD}
        valuePropName="fileList"
        getValueFromEvent={fileListOf}
        rules={[
          {
            validator: (_rule, files: UploadFile[] | undefined) =>
              (files?.[0]?.size ?? 0) > RECEIPT_IMAGE_MAX_BYTES
                ? Promise.reject(new Error(RECEIPT_IMAGE_TOO_LARGE_MESSAGE))
                : Promise.resolve(),
          },
        ]}
      >
        <Upload accept={RECEIPT_ACCEPT} maxCount={1} beforeUpload={() => false}>
          <Button>Chọn ảnh</Button>
        </Upload>
      </Form.Item>
    </>
  );
}
