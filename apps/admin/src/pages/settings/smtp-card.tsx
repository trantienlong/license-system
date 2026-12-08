import { smtpSettingsSchema, type SmtpSettings } from '@license-system/shared';
import { Card, Col, Form, Input, InputNumber, Row } from 'antd';
import { useSettings } from '../../api/settings';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { shape } = smtpSettingsSchema;

function toSmtpValues(smtp: SmtpSettings): SmtpSettings {
  return smtp;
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
            extra="Để nguyên •••• nếu không đổi mật khẩu."
            rules={[zodRule(shape.pass)]}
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

/** Card "SMTP" (FR-133, không bắt buộc): máy chủ gửi mail cho quên mật khẩu web admin. */
export function SmtpCard() {
  const smtp = useSettings('smtp');
  return (
    <Card title="SMTP">
      <SettingsQueryBody query={smtp}>{(data) => <SmtpForm smtp={data} />}</SettingsQueryBody>
    </Card>
  );
}
