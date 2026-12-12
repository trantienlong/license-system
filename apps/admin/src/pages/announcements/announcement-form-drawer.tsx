import {
  ANNOUNCEMENT_LEVEL_LABELS,
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_TARGET_LABELS,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  AdminRole,
  AnnouncementLevel,
  AnnouncementTarget,
  announcementCreateSchema,
  announcementUpdateSchema,
  type AdminMe,
  type AnnouncementCreateInput,
  type AnnouncementItem,
  type AnnouncementUpdate,
} from '@license-system/shared';
import {
  App,
  Button,
  Col,
  DatePicker,
  Drawer,
  Form,
  Input,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  type FormRule,
} from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect } from 'react';
import { useCreateAnnouncement, useUpdateAnnouncement } from '../../api/announcements';
import { usePlans } from '../../api/plans';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { vnWallClock, vnWallClockToIso } from '../../utils/vn-time';
import { zodRule } from '../../utils/zod-rule';
import { AnnouncementPreview } from './announcement-preview';

const { shape } = announcementCreateSchema;

export const CREATE_TITLE = 'Tạo thông báo';
export const EDIT_TITLE = 'Sửa thông báo';
export const NO_END_TEXT = 'Không thời hạn';
const CREATED_MESSAGE = 'Đã tạo thông báo.';
const SAVED_MESSAGE = 'Đã lưu thông báo.';
const STARTS_AT_REQUIRED_MESSAGE = 'Chọn thời điểm bắt đầu.';
const DELETED_PLAN_SUFFIX = ' (đã xóa)';
const DRAWER_WIDTH = 560;
const FORM_NAME = 'announcement-form';
const DATE_TIME_FORMAT = 'DD/MM/YYYY HH:mm';

const LEVEL_OPTIONS = Object.values(AnnouncementLevel).map((level) => ({
  value: level,
  label: ANNOUNCEMENT_LEVEL_LABELS[level],
}));

/**
 * ADMIN chọn mọi đối tượng; vai trò khác chỉ "Khách của tôi" (server trả 403 nếu khác). `OWNER` là
 * khách của người tạo (không đổi khi sửa): sửa thông báo của người khác thì nhãn là
 * "Khách của {người tạo}", như cột Đối tượng của bảng.
 */
function targetOptions(me: AdminMe | null, announcement: AnnouncementItem | undefined) {
  const targets =
    me?.role === AdminRole.ADMIN ? Object.values(AnnouncementTarget) : [AnnouncementTarget.OWNER];
  const ownerLabel =
    announcement && announcement.createdById !== me?.id
      ? `Khách của ${announcement.createdByName}`
      : ANNOUNCEMENT_TARGET_LABELS.OWNER;
  return targets.map((target) => ({
    value: target,
    label: target === AnnouncementTarget.OWNER ? ownerLabel : ANNOUNCEMENT_TARGET_LABELS[target],
  }));
}

/** Giá trị của form. Ô trống của antd là `undefined` hoặc `null`; ô bắt buộc đã qua rule trước khi gửi. */
interface AnnouncementFormValues {
  title: string;
  content: string;
  level: AnnouncementLevel;
  target: AnnouncementTarget;
  planId?: string | null;
  /** Ngày giờ VN (giờ máy mang ngày giờ VN, `vnWallClock`). */
  startsAt: Dayjs;
  endsAt?: Dayjs | null;
  isActive: boolean;
}

type FormKey = keyof AnnouncementFormValues;
const FORM_KEYS: readonly FormKey[] = [
  'title',
  'content',
  'level',
  'target',
  'planId',
  'startsAt',
  'endsAt',
  'isActive',
];

/** Body từ giá trị form: mốc ISO UTC, `planId` chỉ khi theo gói, không thời hạn là null. */
function toInput(values: AnnouncementFormValues): AnnouncementCreateInput {
  return {
    title: values.title,
    content: values.content,
    level: values.level,
    target: values.target,
    planId: values.target === AnnouncementTarget.PLAN ? (values.planId ?? null) : null,
    startsAt: vnWallClockToIso(values.startsAt),
    endsAt: values.endsAt ? vnWallClockToIso(values.endsAt) : null,
    isActive: values.isActive,
  };
}

/** Giá trị form của thông báo đang sửa. Vai trò khác ADMIN luôn ở đối tượng "Khách của tôi". */
function toFormValues(item: AnnouncementItem, me: AdminMe | null): AnnouncementFormValues {
  return {
    title: item.title,
    content: item.content,
    level: item.level,
    target: me?.role === AdminRole.ADMIN ? item.target : AnnouncementTarget.OWNER,
    planId: item.planId,
    startsAt: vnWallClock(item.startsAt),
    endsAt: item.endsAt ? vnWallClock(item.endsAt) : null,
    isActive: item.isActive,
  };
}

/** Giá trị form khi tạo: bây giờ theo giờ VN (tròn phút), Thông tin, bật. */
function createDefaults(me: AdminMe | null): Partial<AnnouncementFormValues> {
  return {
    level: AnnouncementLevel.INFO,
    target: me?.role === AdminRole.ADMIN ? AnnouncementTarget.ALL : AnnouncementTarget.OWNER,
    startsAt: vnWallClock(new Date()).startOf('minute'),
    endsAt: null,
    isActive: true,
  };
}

/** Các ô khác giá trị hiện tại của thông báo, đã chuẩn hóa như API (trim, mốc ISO UTC). */
function changedFields(item: AnnouncementItem, values: AnnouncementFormValues): AnnouncementUpdate {
  const parsed = announcementUpdateSchema.parse(toInput(values));
  const current: Required<AnnouncementUpdate> = {
    title: item.title,
    content: item.content,
    level: item.level,
    target: item.target,
    planId: item.planId,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    isActive: item.isActive,
  };
  const changes: Partial<Record<FormKey, unknown>> = {};
  for (const key of FORM_KEYS) {
    if (parsed[key] !== undefined && parsed[key] !== current[key]) {
      changes[key] = parsed[key];
    }
  }
  return changes as AnnouncementUpdate;
}

const startsAtRule: FormRule = {
  validator: (_rule, value: Dayjs | null | undefined) =>
    value ? Promise.resolve() : Promise.reject(new Error(STARTS_AT_REQUIRED_MESSAGE)),
};

/** Kết thúc (nếu có) phải sau bắt đầu, so như server (mốc ISO). */
const endsAtRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, end: Dayjs | null | undefined) => {
    const start = getFieldValue('startsAt') as Dayjs | null | undefined;
    if (start && end && Date.parse(vnWallClockToIso(end)) <= Date.parse(vnWallClockToIso(start))) {
      return Promise.reject(new Error(ANNOUNCEMENT_TIME_ORDER_MESSAGE));
    }
    return Promise.resolve();
  },
});

const planRule: FormRule = {
  validator: (_rule, value: string | null | undefined) =>
    value ? Promise.resolve() : Promise.reject(new Error(ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE)),
};

interface PlanFieldProps {
  /** Gói đang gắn với thông báo đang sửa (để hiện kể cả khi gói đã xóa). */
  current?: { id: string; name: string | null };
}

/**
 * Ô Gói (chỉ khi đối tượng "Theo gói"). Component riêng để chỉ gọi `GET /plans` khi cần: nhân viên
 * không chọn được "Theo gói" nên không bao giờ tải danh sách gói.
 */
function PlanField({ current }: PlanFieldProps) {
  const plans = usePlans();
  const list = plans.data ?? [];
  const options = list.map((plan) => ({ value: plan.id, label: plan.name }));
  if (current && !list.some((plan) => plan.id === current.id)) {
    // Chỉ biết gói đã xóa khi danh sách đã tải xong; đang tải hoặc lỗi thì hiện tên thường.
    const suffix = plans.data ? DELETED_PLAN_SUFFIX : '';
    options.push({ value: current.id, label: `${current.name ?? 'Gói'}${suffix}` });
  }
  return (
    <Form.Item label="Gói" name="planId" required rules={[planRule]}>
      <Select
        loading={plans.isPending}
        showSearch={{ optionFilterProp: 'label' }}
        placeholder="Chọn gói"
        options={options}
      />
    </Form.Item>
  );
}

export interface AnnouncementFormDrawerProps {
  open: boolean;
  /** Thông báo đang sửa; không có thì Drawer ở chế độ tạo. */
  announcement?: AnnouncementItem;
  /** Người đang đăng nhập: quyết định các lựa chọn đối tượng. */
  me: AdminMe | null;
  onClose: () => void;
}

/**
 * Drawer tạo / sửa thông báo app (UX 3.12, FR-110) kèm khung xem trước như trong phần mềm (UX 4.7).
 * Kiểm tra từng ô bằng schema dùng chung với API; ngày giờ chọn theo giờ VN, gửi mốc ISO UTC. ADMIN
 * chọn Tất cả khách / Theo gói (bắt buộc chọn gói) / Khách của tôi; nhân viên chỉ "Khách của tôi".
 * Khi sửa chỉ gửi các ô đã đổi; không đổi gì thì đóng, không gửi. Lỗi 400 gắn vào ô theo `field`.
 */
export function AnnouncementFormDrawer({
  open,
  announcement,
  me,
  onClose,
}: AnnouncementFormDrawerProps) {
  const [form] = Form.useForm<AnnouncementFormValues>();
  const create = useCreateAnnouncement();
  const update = useUpdateAnnouncement();
  const { message } = App.useApp();
  const title = Form.useWatch('title', form);
  const content = Form.useWatch('content', form);
  const level = Form.useWatch('level', form);
  const target = Form.useWatch('target', form);
  const editing = announcement !== undefined;
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue(editing ? toFormValues(announcement, me) : createDefaults(me));
    }
  }, [open, editing, announcement, me, form]);

  const showError = (err: unknown) => {
    type FieldErrors = Parameters<typeof form.setFields>[0];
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

  const submit = (values: AnnouncementFormValues) => {
    if (editing) {
      const input = changedFields(announcement, values);
      if (Object.keys(input).length === 0) {
        onClose();
        return;
      }
      update.mutate(
        { id: announcement.id, input },
        { onSuccess: done(SAVED_MESSAGE), onError: showError },
      );
      return;
    }
    create.mutate(toInput(values), { onSuccess: done(CREATED_MESSAGE), onError: showError });
  };

  const currentPlan =
    announcement?.planId != null
      ? { id: announcement.planId, name: announcement.planName }
      : undefined;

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
      <Form<AnnouncementFormValues>
        form={form}
        layout="vertical"
        name={FORM_NAME}
        onFinish={submit}
      >
        <Form.Item label="Tiêu đề" name="title" required rules={[zodRule(shape.title)]}>
          <Input autoComplete="off" placeholder="Ví dụ: Bảo trì máy chủ tối nay" />
        </Form.Item>
        <Form.Item label="Nội dung" name="content" required rules={[zodRule(shape.content)]}>
          <Input.TextArea rows={5} />
        </Form.Item>
        <Form.Item label="Mức độ" name="level" required rules={[zodRule(shape.level)]}>
          <Radio.Group options={LEVEL_OPTIONS} />
        </Form.Item>
        <Form.Item label="Đối tượng" name="target" required rules={[zodRule(shape.target)]}>
          <Radio.Group options={targetOptions(me, announcement)} />
        </Form.Item>
        {target === AnnouncementTarget.PLAN && <PlanField current={currentPlan} />}
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item label="Bắt đầu" name="startsAt" required rules={[startsAtRule]}>
              <DatePicker
                showTime={{ format: 'HH:mm' }}
                format={DATE_TIME_FORMAT}
                allowClear={false}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              label="Kết thúc"
              name="endsAt"
              dependencies={['startsAt']}
              rules={[endsAtRule]}
            >
              <DatePicker
                showTime={{ format: 'HH:mm' }}
                format={DATE_TIME_FORMAT}
                allowClear
                placeholder={NO_END_TEXT}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="Bật" name="isActive" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
      <AnnouncementPreview title={title} content={content} level={level} />
    </Drawer>
  );
}
