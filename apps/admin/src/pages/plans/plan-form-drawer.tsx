import {
  DURATION_UNIT_LABELS,
  DurationUnit,
  PLAN_MAX_DEVICES_MAX,
  PLAN_PRICE_MAX,
  planCreateSchema,
  planUpdateSchema,
  type PlanCreateInput,
  type PlanItem,
  type PlanUpdate,
} from '@license-system/shared';
import { App, Button, Drawer, Form, Input, InputNumber, Select, Space } from 'antd';
import { useEffect } from 'react';
import { useCreatePlan, useUpdatePlan } from '../../api/plans';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';

const { shape } = planCreateSchema;

export const CREATE_TITLE = 'Tạo gói';
export const EDIT_TITLE = 'Sửa gói';
const CREATED_MESSAGE = 'Đã tạo gói.';
const SAVED_MESSAGE = 'Đã lưu gói.';
const DRAWER_WIDTH = 480;
const FORM_NAME = 'plan-form';
/** id antd gán cho ô `durationValue` (`<tên form>_<tên ô>`), để nhãn "Thời hạn" trỏ vào ô số. */
const DURATION_VALUE_ID = `${FORM_NAME}_durationValue`;

const UNIT_OPTIONS = Object.values(DurationUnit).map((unit) => ({
  value: unit,
  label: DURATION_UNIT_LABELS[unit],
}));

/** Ô sửa được của Drawer (cờ đang bán và mặc định khi gia hạn đổi trên bảng). */
type PlanFormValues = Pick<
  PlanCreateInput,
  'name' | 'description' | 'durationValue' | 'durationUnit' | 'price' | 'maxDevices'
>;
type FormKey = keyof PlanFormValues;
const FORM_KEYS: readonly FormKey[] = [
  'name',
  'description',
  'durationValue',
  'durationUnit',
  'price',
  'maxDevices',
];

const CREATE_DEFAULTS: Partial<PlanFormValues> = {
  durationValue: 1,
  durationUnit: DurationUnit.MONTH,
  maxDevices: 1,
};

function toFormValues(item: PlanItem): PlanFormValues {
  return {
    name: item.name,
    description: item.description ?? '',
    durationValue: item.durationValue,
    durationUnit: item.durationUnit,
    price: item.price,
    maxDevices: item.maxDevices,
  };
}

/** Các ô khác giá trị hiện tại của gói, đã chuẩn hóa như API (trim, `''` thành null). */
function changedFields(item: PlanItem, values: PlanFormValues): PlanUpdate {
  const parsed = planUpdateSchema.parse(values);
  const changes: Partial<Record<FormKey, unknown>> = {};
  for (const key of FORM_KEYS) {
    if (parsed[key] !== undefined && parsed[key] !== item[key]) {
      changes[key] = parsed[key];
    }
  }
  return changes as PlanUpdate;
}

export interface PlanFormDrawerProps {
  open: boolean;
  /** Gói đang sửa; không có thì Drawer ở chế độ tạo. */
  plan?: PlanItem;
  onClose: () => void;
}

/**
 * Drawer tạo / sửa gói (UX 3.12). Kiểm tra từng ô bằng schema dùng chung với API. Khi sửa chỉ gửi
 * các ô đã đổi; không đổi gì thì đóng, không gửi request.
 */
export function PlanFormDrawer({ open, plan, onClose }: PlanFormDrawerProps) {
  const [form] = Form.useForm<PlanFormValues>();
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const { message } = App.useApp();
  const editing = plan !== undefined;
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(editing ? toFormValues(plan) : CREATE_DEFAULTS);
    }
  }, [open, editing, plan, form]);

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
    const fields = apiFieldErrors(err);
    form.setFields(
      fields.map(({ field, message: error }) => ({
        name: field.split('.'),
        errors: [error],
      })) as FieldErrors,
    );
    void message.error(apiErrorMessage(err));
  };

  const done = (text: string) => () => {
    void message.success(text);
    onClose();
  };

  const submit = (values: PlanFormValues) => {
    if (editing) {
      const input = changedFields(plan, values);
      if (Object.keys(input).length === 0) {
        onClose();
        return;
      }
      update.mutate({ id: plan.id, input }, { onSuccess: done(SAVED_MESSAGE), onError: showError });
      return;
    }
    create.mutate(values, { onSuccess: done(CREATED_MESSAGE), onError: showError });
  };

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
      <Form<PlanFormValues> form={form} layout="vertical" name={FORM_NAME} onFinish={submit}>
        <Form.Item label="Tên gói" name="name" required rules={[zodRule(shape.name)]}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label="Mô tả" name="description" rules={[zodRule(shape.description)]}>
          <Input.TextArea rows={3} />
        </Form.Item>
        {/* Hai ô cùng hàng: lỗi của ô con (`noStyle`) hiện dưới hàng "Thời hạn". */}
        <Form.Item label="Thời hạn" htmlFor={DURATION_VALUE_ID} required>
          <Space.Compact block>
            <Form.Item name="durationValue" noStyle rules={[zodRule(shape.durationValue)]}>
              <InputNumber min={1} precision={0} style={{ width: '60%' }} />
            </Form.Item>
            <Form.Item name="durationUnit" noStyle rules={[zodRule(shape.durationUnit)]}>
              <Select
                aria-label="Đơn vị thời hạn"
                options={UNIT_OPTIONS}
                style={{ width: '40%' }}
              />
            </Form.Item>
          </Space.Compact>
        </Form.Item>
        <Form.Item label="Giá" name="price" required rules={[zodRule(shape.price)]}>
          <InputNumber
            min={0}
            max={PLAN_PRICE_MAX}
            precision={0}
            suffix="₫"
            style={{ width: '100%' }}
          />
        </Form.Item>
        <Form.Item label="Số máy" name="maxDevices" required rules={[zodRule(shape.maxDevices)]}>
          <InputNumber min={1} max={PLAN_MAX_DEVICES_MAX} precision={0} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
