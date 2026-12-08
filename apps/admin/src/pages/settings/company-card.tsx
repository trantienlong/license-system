import {
  LOGO_CONTENT_TYPES,
  LOGO_MAX_BYTES,
  LOGO_TOO_LARGE_MESSAGE,
  LOGO_TYPE_MESSAGE,
  companySettingsSchema,
  type CompanySettings,
  type CompanySettingsInput,
} from '@license-system/shared';
import { App, Button, Card, Form, Input, Skeleton, Space, Typography, Upload } from 'antd';
import { useCompanyLogo, useSettings, useUploadCompanyLogo } from '../../api/settings';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { Text } = Typography;
const { shape } = companySettingsSchema;

const LOGO_ACCEPT = LOGO_CONTENT_TYPES.join(',');
const LOGO_HINT = 'Ảnh PNG hoặc JPEG, tối đa 1 MB.';
const LOGO_SAVED_MESSAGE = 'Đã cập nhật logo.';
const LOGO_LOAD_ERROR = 'Không tải được ảnh logo.';

function toCompanyValues({ name, address, phone, zalo }: CompanySettings): CompanySettingsInput {
  return { name, address, phone, zalo };
}

/** Lỗi của file logo người dùng chọn (loại theo `type` của trình duyệt, kích thước); null khi hợp lệ. */
function logoFileError(file: File): string | null {
  if (!(LOGO_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return LOGO_TYPE_MESSAGE;
  }
  return file.size > LOGO_MAX_BYTES ? LOGO_TOO_LARGE_MESSAGE : null;
}

/** Xem trước logo đã lưu và nút tải logo mới (gửi ngay khi chọn file hợp lệ). */
function CompanyLogoField({ logoKey }: { logoKey: string | null }) {
  const logo = useCompanyLogo(logoKey);
  const upload = useUploadCompanyLogo();
  const { message } = App.useApp();

  const beforeUpload = (file: File) => {
    const error = logoFileError(file);
    if (error) {
      void message.error(error);
      return false;
    }
    upload.mutate(file, {
      onSuccess: () => void message.success(LOGO_SAVED_MESSAGE),
      onError: (err) => void message.error(apiFieldErrors(err)[0]?.message ?? apiErrorMessage(err)),
    });
    // Không để Upload tự gửi: mutation ở trên gửi qua `http` (có Bearer).
    return false;
  };

  let preview;
  if (logoKey === null) {
    preview = <Text type="secondary">Chưa có logo.</Text>;
  } else if (logo.data) {
    preview = (
      <img
        alt="Logo công ty"
        src={logo.data}
        style={{ display: 'block', maxHeight: 80, maxWidth: 240, objectFit: 'contain' }}
      />
    );
  } else if (logo.isError) {
    preview = <Text type="danger">{LOGO_LOAD_ERROR}</Text>;
  } else {
    preview = <Skeleton.Image active style={{ width: 80, height: 80 }} />;
  }

  return (
    <Form.Item label="Logo" extra={LOGO_HINT}>
      <Space size={16} align="center" wrap>
        {preview}
        <Upload
          accept={LOGO_ACCEPT}
          showUploadList={false}
          maxCount={1}
          disabled={upload.isPending}
          beforeUpload={beforeUpload}
        >
          <Button loading={upload.isPending}>Tải logo lên</Button>
        </Upload>
      </Space>
    </Form.Item>
  );
}

function CompanyForm({ company }: { company: CompanySettings }) {
  const { form, save, saving } = useSettingsForm('company', toCompanyValues);

  return (
    <Form<CompanySettingsInput>
      name="company-settings"
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={toCompanyValues(company)}
      onFinish={save}
    >
      <CompanyLogoField logoKey={company.logoKey} />
      <Form.Item label="Tên công ty" name="name" rules={[zodRule(shape.name)]}>
        <Input />
      </Form.Item>
      <Form.Item label="Địa chỉ" name="address" rules={[zodRule(shape.address)]}>
        <Input />
      </Form.Item>
      <Form.Item label="Số điện thoại" name="phone" rules={[zodRule(shape.phone)]}>
        <Input />
      </Form.Item>
      <Form.Item label="Zalo" name="zalo" rules={[zodRule(shape.zalo)]}>
        <Input />
      </Form.Item>
      <SaveButton loading={saving} />
    </Form>
  );
}

/** Card "Công ty" (FR-130): tên, địa chỉ, SĐT, Zalo, logo (dùng cho phiếu thu, màn hình hết hạn). */
export function CompanyCard() {
  const company = useSettings('company');
  return (
    <Card title="Công ty">
      <SettingsQueryBody query={company}>
        {(data) => <CompanyForm company={data} />}
      </SettingsQueryBody>
    </Card>
  );
}
