import {
  DURATION_UNIT_LABELS,
  DurationUnit,
  ErrorCode,
  ORDER_DURATION_UNIT_MESSAGE,
  ORDER_DURATION_VALUE_REQUIRED_MESSAGE,
  ORDER_LIST_PRICE_REQUIRED_MESSAGE,
  ORDER_TERMS_REQUIRED_MESSAGE,
  PLAN_DURATION_VALUE_MAX,
  PLAN_PRICE_MAX,
  formatVnd,
  orderQuoteSchema,
  orderTermsSchema,
  type OrderQuoteResult,
  type OrderTermsInput,
} from '@license-system/shared';
import { Form, Input, InputNumber, Select, Space, Spin, Switch, Typography } from 'antd';
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { useOrderQuote } from '../../api/orders';
import { usePlans } from '../../api/plans';
import { apiErrorCode, apiErrorMessage } from '../../utils/api-error';
import { discountErrorMessage } from '../../utils/discount-error';
import { formatVnDate } from '../../utils/vn-time';
import { zodRule } from '../../utils/zod-rule';

const { Text } = Typography;
const { shape } = orderTermsSchema;

/** Tên các ô của đơn trong form: nằm dưới `order` (như body tạo khách "Chờ thanh toán"). */
const FIELD: Readonly<Record<keyof OrderTermsInput, string[]>> = {
  planId: ['order', 'planId'],
  durationValue: ['order', 'durationValue'],
  durationUnit: ['order', 'durationUnit'],
  listPrice: ['order', 'listPrice'],
  discountCode: ['order', 'discountCode'],
};

const UNIT_OPTIONS = Object.values(DurationUnit).map((unit) => ({
  value: unit,
  label: DURATION_UNIT_LABELS[unit],
}));

/** Mã giảm giá như API nhận: trim, chữ hoa; rỗng là không dùng mã. */
function normalizeCode(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const code = value.trim().toUpperCase();
  return code === '' ? null : code;
}

export interface OrderTermsFieldsProps {
  /** Khách có sẵn (RenewModal, Story 2.9): báo giá cộng từ hạn hiện tại. Không có: khách mới. */
  customerId?: string;
  /**
   * Báo giá hiện tại mỗi khi đổi (Story 2.9: điền sẵn số tiền thực nhận, tóm tắt); đang tải, lỗi
   * hoặc điều khoản chưa đủ thì `undefined`.
   */
  onQuoteChange?: (quote: OrderQuoteResult | undefined) => void;
}

/**
 * Điều khoản của đơn trong một form antd (UX 3.4 phần 2, 3.6): chọn Gói (gói đang bán, nhãn kèm
 * giá) hoặc bật "Tự nhập thời hạn" → Số lượng + đơn vị + Giá; ô Mã giảm giá; dòng tổng theo
 * `POST /orders/quote`. Các ô nằm dưới `order`; ô của nhánh không hiện có `preserve={false}` nên
 * giá trị gửi đi chỉ có trường của nhánh đang chọn. Mã giảm giá áp vào báo giá khi rời ô hoặc Enter.
 */
export function OrderTermsFields({ customerId, onQuoteChange }: OrderTermsFieldsProps) {
  const form = Form.useFormInstance();
  const order = Form.useWatch<OrderTermsInput | undefined>(['order'], form);
  const plans = usePlans();
  const [manual, setManual] = useState(false);
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const switchId = useId();

  // Mã đang gõ chưa áp vào báo giá: thay bằng mã đã áp (không có thì bỏ khóa).
  const parsed = orderQuoteSchema.safeParse({
    ...order,
    discountCode: appliedCode ?? undefined,
    ...(customerId !== undefined && { customerId }),
  });
  const quote = useOrderQuote(parsed.success ? parsed.data : null);
  const current = parsed.success && !quote.isError && !quote.isFetching ? quote.data : undefined;
  // Nơi gọi thường truyền hàm mới mỗi lần render: effect chỉ chạy khi báo giá đổi.
  const notifyQuote = useEffectEvent((value: OrderQuoteResult | undefined) => {
    onQuoteChange?.(value);
  });
  useEffect(() => {
    notifyQuote(current);
  }, [current]);

  const applyCode = () => {
    const code = normalizeCode(form.getFieldValue(FIELD.discountCode));
    form.setFieldValue(FIELD.discountCode, code ?? undefined);
    setAppliedCode(code);
  };

  const planOptions = (plans.data ?? [])
    .filter((plan) => plan.isActive)
    .map((plan) => ({ value: plan.id, label: `${plan.name} — ${formatVnd(plan.price)}` }));

  const discountRejected =
    quote.isError && apiErrorCode(quote.error) === ErrorCode.DISCOUNT_INVALID;
  const discountAmount = quote.data?.discountAmount ?? 0;

  return (
    <>
      {manual ? (
        <>
          {/* Hai ô cùng hàng: lỗi của ô con (`noStyle`) hiện dưới hàng "Thời hạn". */}
          <Form.Item label="Thời hạn" required>
            <Space.Compact block>
              <Form.Item
                name={FIELD.durationValue}
                noStyle
                preserve={false}
                rules={[
                  { required: true, message: ORDER_DURATION_VALUE_REQUIRED_MESSAGE },
                  zodRule(shape.durationValue),
                ]}
              >
                <InputNumber
                  aria-label="Số lượng"
                  min={1}
                  max={PLAN_DURATION_VALUE_MAX}
                  precision={0}
                  placeholder="Số lượng"
                  style={{ width: '60%' }}
                />
              </Form.Item>
              <Form.Item
                name={FIELD.durationUnit}
                noStyle
                preserve={false}
                rules={[
                  { required: true, message: ORDER_DURATION_UNIT_MESSAGE },
                  zodRule(shape.durationUnit),
                ]}
              >
                <Select
                  aria-label="Đơn vị thời hạn"
                  placeholder="Đơn vị"
                  options={UNIT_OPTIONS}
                  style={{ width: '40%' }}
                />
              </Form.Item>
            </Space.Compact>
          </Form.Item>
          <Form.Item
            label="Giá"
            name={FIELD.listPrice}
            required
            preserve={false}
            rules={[
              { required: true, message: ORDER_LIST_PRICE_REQUIRED_MESSAGE },
              zodRule(shape.listPrice),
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
        </>
      ) : (
        <Form.Item
          label="Gói"
          name={FIELD.planId}
          required
          preserve={false}
          rules={[{ required: true, message: ORDER_TERMS_REQUIRED_MESSAGE }]}
        >
          <Select
            placeholder="Chọn gói"
            loading={plans.isLoading}
            options={planOptions}
            notFoundContent="Chưa có gói đang bán."
          />
        </Form.Item>
      )}
      <Form.Item label="Tự nhập thời hạn" htmlFor={switchId}>
        <Switch id={switchId} checked={manual} onChange={setManual} />
      </Form.Item>
      {/* `preserve={false}`: mã đã áp nằm trong state của component, nên khi bị gỡ (Drawer chọn
          "Dùng thử") ô mã cũng phải mất, không để mã chưa áp vào báo giá được gửi khi quay lại. */}
      <Form.Item
        label="Mã giảm giá"
        name={FIELD.discountCode}
        preserve={false}
        rules={[zodRule(shape.discountCode)]}
        extra={discountAmount > 0 ? `Giảm ${formatVnd(discountAmount)}` : undefined}
        {...(discountRejected && {
          validateStatus: 'error' as const,
          help: discountErrorMessage(quote.error),
        })}
      >
        <Input
          autoComplete="off"
          onBlur={applyCode}
          onPressEnter={(event) => {
            event.preventDefault();
            applyCode();
          }}
        />
      </Form.Item>
      <div style={{ marginBottom: 24 }}>
        {quote.isFetching && <Spin size="small" />}
        {quote.data && !quote.isFetching && (
          <Space orientation="vertical" size={4}>
            <Text strong>Phải trả: {formatVnd(quote.data.amountDue)}</Text>
            <Text>Hết hạn dự kiến: {formatVnDate(quote.data.newExpiresAt)}</Text>
          </Space>
        )}
        {quote.isError && !discountRejected && (
          <Text type="danger">{apiErrorMessage(quote.error)}</Text>
        )}
      </div>
    </>
  );
}
