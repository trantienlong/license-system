import {
  SMTP_PASSWORD_MASK,
  SMTP_PASSWORD_REENTER_MESSAGE,
  smtpSettingsSchema,
  smtpTestSchema,
  type SmtpSettings,
  type SmtpTestInput,
} from '@license-system/shared';
import {
  App,
  Button,
  Card,
  Col,
  Divider,
  Form,
  type FormRule,
  Input,
  InputNumber,
  Row,
} from 'antd';
import { useSendSmtpTest, useSettings } from '../../api/settings';
import { apiErrorMessage } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { shape } = smtpSettingsSchema;

function toSmtpValues(smtp: SmtpSettings): SmtpSettings {
  return smtp;
}

/**
 * Đã có mật khẩu lưu (`saved.pass` là `••••`) mà máy chủ hoặc tên đăng nhập khác bản đã lưu thì ô
 * mật khẩu bắt buộc: không rỗng, không `••••` (Story 7.2, UX 3.12). API cũng trả 400 nếu nhận
 * `••••` trong trường hợp này. So với dữ liệu của server (`saved`, cập nhật sau mỗi lần lưu).
 */
function passwordReentryRule(saved: SmtpSettings): FormRule {
  return ({ getFieldValue }) => ({
    validator: (_rule, value: unknown) => {
      const host = String(getFieldValue('host') ?? '').trim();
      const user = String(getFieldValue('user') ?? '');
      const changed = host !== saved.host.trim() || user !== saved.user;
      const missing = value === undefined || value === '' || value === SMTP_PASSWORD_MASK;
      if (saved.pass !== '' && changed && missing) {
        return Promise.reject(new Error(SMTP_PASSWORD_REENTER_MESSAGE));
      }
      return Promise.resolve();
    },
  });
}

function SmtpForm({ smtp }: { smtp: SmtpSettings }) {
  const { form, save, saving } = useSettingsForm('smtp', toSmtpValues);

  return (
    <Form<SmtpSettings>
      name="smtp-settings"
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={smtp}
      onFinish={save}
      autoComplete="off"
    >
      <Row gutter={16}>
        <Col xs={24} md={16}>
          <Form.Item label="Máy chủ SMTP" name="host" rules={[zodRule(shape.host)]}>
            <Input placeholder="smtp.example.com" />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Cổng" name="port" rules={[zodRule(shape.port)]}>
            <InputNumber style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Tên đăng nhập SMTP" name="user" rules={[zodRule(shape.user)]}>
            <Input autoComplete="off" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Mật khẩu SMTP"
            name="pass"
            extra="Để nguyên •••• nếu không đổi mật khẩu. Đổi máy chủ hoặc tài khoản thì nhập lại."
            dependencies={['host', 'user']}
            rules={[zodRule(shape.pass), passwordReentryRule(smtp)]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Col>
        <Col xs={24}>
          <Form.Item label="Email người gửi" name="from" rules={[zodRule(shape.from)]}>
            <Input placeholder="noreply@example.com" />
          </Form.Item>
        </Col>
      </Row>
      <SaveButton loading={saving} />
    </Form>
  );
}

/**
 * Gửi email thử (FR-133) bằng cấu hình đã lưu, không bằng giá trị đang sửa trên form phía trên:
 * Admin lưu trước rồi mới thử.
 */
function SmtpTestForm() {
  const sendTest = useSendSmtpTest();
  const { message } = App.useApp();

  const onFinish = (values: SmtpTestInput) => {
    sendTest.mutate(values, {
      onSuccess: () => {
        void message.success('Đã gửi email thử.');
      },
      onError: (err) => {
        void message.error(apiErrorMessage(err));
      },
    });
  };

  return (
    <Form<SmtpTestInput>
      name="smtp-test"
      layout="vertical"
      requiredMark={false}
      onFinish={onFinish}
    >
      <Form.Item
        label="Email nhận thử"
        name="to"
        extra="Gửi bằng cấu hình đã lưu."
        rules={[zodRule(smtpTestSchema.shape.to)]}
      >
        <Input placeholder="ban@example.com" autoComplete="email" />
      </Form.Item>
      <Form.Item style={{ marginBottom: 0 }}>
        <Button htmlType="submit" loading={sendTest.isPending}>
          Gửi email thử
        </Button>
      </Form.Item>
    </Form>
  );
}

/** Card "SMTP" (FR-133, không bắt buộc): máy chủ gửi mail cho quên mật khẩu web admin. */
export function SmtpCard() {
  const smtp = useSettings('smtp');
  return (
    <Card title="SMTP">
      <SettingsQueryBody query={smtp}>
        {(data) => (
          <>
            <SmtpForm smtp={data} />
            <Divider />
            <SmtpTestForm />
          </>
        )}
      </SettingsQueryBody>
    </Card>
  );
}
