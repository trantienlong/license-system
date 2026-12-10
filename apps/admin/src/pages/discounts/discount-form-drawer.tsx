import {
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_TYPE_LABELS,
  DISCOUNT_VALUE_REQUIRED_MESSAGE,
  DiscountType,
  ERROR_MESSAGES,
  ErrorCode,
  discountCodeCreateSchema,
  discountCodeUpdateSchema,
  discountValueIssue,
  type DiscountCodeCreateInput,
  type DiscountCodeItem,
  type DiscountCodeUpdate,
  type PlanItem,
} from '@license-system/shared';
import {
  App,
  Button,
  DatePicker,
  Drawer,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  type FormRule,
} from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect } from 'react';
import { useCreateDiscountCode, useUpdateDiscountCode } from '../../api/discount-codes';
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { vnDateString, vnDay } from '../../utils/vn-time';
import { zodRule } from '../../utils/zod-rule';

const { shape } = discountCodeCreateSchema;

export const CREATE_TITLE = 'Tạo mã';
export const EDIT_TITLE = 'Sửa mã giảm giá';
export const UNLIMITED_TEXT = 'Không giới hạn';
export const EVERY_PLAN_TEXT = 'Mọi gói';
export const DELETED_PLAN_TEXT = 'Gói đã xóa';
const CREATED_MESSAGE = 'Đã tạo mã giảm giá.';
const SAVED_MESSAGE = 'Đã lưu mã giảm giá.';
const DRAWER_WIDTH = 480;
const FORM_NAME = 'discount-form';
const DATE_FORMAT = 'DD/MM/YYYY';
const API_DATE_FORMAT = 'YYYY-MM-DD';

const TYPE_OPTIONS = Object.values(DiscountType).map((type) => ({
  value: type,
  label: DISCOUNT_TYPE_LABELS[type],
}));

/** Giá trị của form. Ô trống của antd là `undefined` hoặc `null`; ô bắt buộc đã qua rule trước khi gửi. */
interface DiscountFormValues {
  code: string;
  type: DiscountType;
  value: number;
  startDate?: Dayjs | null;
  endDate?: Dayjs | null;
  maxUses?: number | null;
  planIds?: string[];
}

/** Ô của Drawer (cờ Bật đổi trên bảng). */
type FormKey = 'code' | 'type' | 'value' | 'startDate' | 'endDate' | 'maxUses' | 'planIds';
const FORM_KEYS: readonly FormKey[] = [
  'code',
  'type',
  'value',
  'startDate',
  'endDate',
  'maxUses',
  'planIds',
];

const CREATE_DEFAULTS: Partial<DiscountFormValues> = { type: DiscountType.PERCENT, planIds: [] };

/** Body từ giá trị form: ngày dạng `YYYY-MM-DD`, ô trống là null (không giới hạn) hoặc `[]`. */
function toInput(values: DiscountFormValues): DiscountCodeCreateInput {
  return {
    code: values.code,
    type: values.type,
    value: values.value,
    startDate: values.startDate ? values.startDate.format(API_DATE_FORMAT) : null,
    endDate: values.endDate ? values.endDate.format(API_DATE_FORMAT) : null,
    maxUses: values.maxUses ?? null,
    planIds: values.planIds ?? [],
  };
}

function toFormValues(item: DiscountCodeItem): DiscountFormValues {
  return {
    code: item.code,
    type: item.type,
    value: item.value,
    startDate: item.startsAt ? vnDay(item.startsAt) : null,
    endDate: item.endsAt ? vnDay(item.endsAt) : null,
    maxUses: item.maxUses,
    planIds: item.planIds,
  };
}

/** Giá trị hiện tại của mã ở dạng body (ngày VN `YYYY-MM-DD`). */
function currentInput(item: DiscountCodeItem): Required<DiscountCodeUpdate> {
  return {
    code: item.code,
    type: item.type,
    value: item.value,
    startDate: item.startsAt ? vnDateString(item.startsAt) : null,
    endDate: item.endsAt ? vnDateString(item.endsAt) : null,
    maxUses: item.maxUses,
    planIds: item.planIds,
    isActive: item.isActive,
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const set = new Set<unknown>(a);
    return new Set<unknown>(b).size === set.size && b.every((item) => set.has(item));
  }
  return a === b;
}

/** Các ô khác giá trị hiện tại của mã, đã chuẩn hóa như API (mã chữ hoa; gói so như tập). */
function changedFields(item: DiscountCodeItem, values: DiscountFormValues): DiscountCodeUpdate {
  const parsed = discountCodeUpdateSchema.parse(toInput(values));
  const current = currentInput(item);
  const changes: Partial<Record<FormKey, unknown>> = {};
  for (const key of FORM_KEYS) {
    if (parsed[key] !== undefined && !sameValue(parsed[key], current[key])) {
      changes[key] = parsed[key];
    }
  }
  return changes as DiscountCodeUpdate;
}

/** Giá trị giảm hợp lệ theo loại đang chọn (cùng `discountValueIssue` với API). */
const valueRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, value: unknown) => {
    if (value === undefined || value === null) {
      return Promise.reject(new Error(DISCOUNT_VALUE_REQUIRED_MESSAGE));
    }
    const type = getFieldValue('type') as DiscountType | undefined;
    const issue = type ? discountValueIssue(type, value as number) : null;
    return issue ? Promise.reject(new Error(issue)) : Promise.resolve();
  },
});

/** Ngày kết thúc không trước ngày bắt đầu. */
const endDateRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, end: Dayjs | null | undefined) => {
    const start = getFieldValue('startDate') as Dayjs | null | undefined;
    if (start && end && end.format(API_DATE_FORMAT) < start.format(API_DATE_FORMAT)) {
      return Promise.reject(new Error(DISCOUNT_DATE_ORDER_MESSAGE));
    }
    return Promise.resolve();
  },
});

export interface DiscountFormDrawerProps {
  open: boolean;
  /** Mã đang sửa; không có thì Drawer ở chế độ tạo. */
  discountCode?: DiscountCodeItem;
  /** Gói chưa xóa cho ô Gói áp dụng. */
  plans: readonly PlanItem[];
  onClose: () => void;
}

/**
 * Drawer tạo / sửa mã giảm giá (UX 3.12). Kiểm tra từng ô bằng schema và hàm dùng chung với API;
 * ngày chọn theo lịch, gửi `YYYY-MM-DD` (server đổi sang 00:00 / 23:59:59 giờ VN). Khi sửa chỉ gửi
 * các ô đã đổi; không đổi gì thì đóng, không gửi request.
 */
export function DiscountFormDrawer({
  open,
  discountCode,
  plans,
  onClose,
}: DiscountFormDrawerProps) {
  const [form] = Form.useForm<DiscountFormValues>();
  const create = useCreateDiscountCode();
  const update = useUpdateDiscountCode();
  const { message } = App.useApp();
  const type = Form.useWatch('type', form);
  const editing = discountCode !== undefined;
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(editing ? toFormValues(discountCode) : CREATE_DEFAULTS);
    }
  }, [open, editing, discountCode, form]);

  // Gói đã xóa sau khi gắn vào mã vẫn hiện trong ô (nhãn "Gói đã xóa") để giữ hoặc bỏ được.
  const knownPlanIds = new Set(plans.map((plan) => plan.id));
  const planOptions = [
    ...plans.map((plan) => ({ value: plan.id, label: plan.name })),
    ...(discountCode?.planIds ?? [])
      .filter((id) => !knownPlanIds.has(id))
      .map((id) => ({ value: id, label: DELETED_PLAN_TEXT })),
  ];

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
    if (apiErrorCode(err) === ErrorCode.DISCOUNT_CODE_TAKEN) {
      form.setFields([{ name: 'code', errors: [ERROR_MESSAGES.DISCOUNT_CODE_TAKEN] }]);
      return;
    }
    // Mọi ô ở cấp đầu: lỗi của `planIds.0` gắn vào ô `planIds`.
    form.setFields(
      apiFieldErrors(err).map(({ field, message: error }) => ({
        name: field.split('.')[0],
        errors: [error],
      })) as FieldErrors,
    );
    void message.error(apiErrorMessage(err));
  };

  const done = (text: string) => () => {
    void message.success(text);
    onClose();
  };

  const submit = (values: DiscountFormValues) => {
    if (editing) {
      const input = changedFields(discountCode, values);
      if (Object.keys(input).length === 0) {
        onClose();
        return;
      }
      update.mutate(
        { id: discountCode.id, input },
        { onSuccess: done(SAVED_MESSAGE), onError: showError },
      );
      return;
    }
    create.mutate(toInput(values), { onSuccess: done(CREATED_MESSAGE), onError: showError });
  };

  const percent = type !== DiscountType.FIXED;

  return (
    <Drawer
      title={editing ? EDIT_TITLE : CREATE_TITLE}
      open={open}
      onClose={onClose}
      size={DRAWER_WIDTH}
      destroyOnHidden
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={saving} onClick={() => form.submit()}>
            {editing ? 'Lưu' : CREATE_TITLE}
          </Button>
        </Space>
      }
    >
      <Form<DiscountFormValues> form={form} layout="vertical" name={FORM_NAME} onFinish={submit}>
        <Form.Item label="Mã" name="code" required rules={[zodRule(shape.code)]}>
          <Input autoComplete="off" placeholder="Ví dụ GIAM50" />
        </Form.Item>
        <Form.Item label="Loại" name="type" required rules={[zodRule(shape.type)]}>
          <Radio.Group options={TYPE_OPTIONS} />
        </Form.Item>
        <Form.Item
          label="Giá trị"
          name="value"
          required
          dependencies={['type']}
          rules={[valueRule]}
        >
          {/* Không đặt min / max: số ngoài khoảng vẫn vào form để rule báo đúng câu của API. */}
          <InputNumber precision={0} suffix={percent ? '%' : '₫'} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="Ngày bắt đầu" name="startDate">
          <DatePicker format={DATE_FORMAT} allowClear style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label="Ngày kết thúc"
          name="endDate"
          dependencies={['startDate']}
          rules={[endDateRule]}
        >
          <DatePicker format={DATE_FORMAT} allowClear style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="Lượt tối đa" name="maxUses" rules={[zodRule(shape.maxUses)]}>
          <InputNumber precision={0} placeholder={UNLIMITED_TEXT} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="Gói áp dụng" name="planIds">
          <Select
            mode="multiple"
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            placeholder={EVERY_PLAN_TEXT}
            options={planOptions}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
