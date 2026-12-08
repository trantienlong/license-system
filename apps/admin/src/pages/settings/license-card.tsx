import { SessionPolicy, licenseSettingsSchema, type LicenseSettings } from '@license-system/shared';
import { Card, Col, Form, Input, InputNumber, Row, Select, Switch } from 'antd';
import { useSettings } from '../../api/settings';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { shape } = licenseSettingsSchema;

const SESSION_POLICY_OPTIONS = [
  { value: SessionPolicy.KICK_OLD, label: 'Đăng nhập mới đá phiên cũ' },
  { value: SessionPolicy.REJECT_NEW, label: 'Từ chối đăng nhập mới' },
];

const NUMBER_STYLE = { width: '100%' } as const;

function toLicenseValues(license: LicenseSettings): LicenseSettings {
  return license;
}

function LicenseForm({ license }: { license: LicenseSettings }) {
  const { form, save, saving } = useSettingsForm('license', toLicenseValues);

  return (
    <Form<LicenseSettings>
      name="license-settings"
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={license}
      onFinish={save}
    >
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item
            label="Cảnh báo trước hạn (ngày)"
            name="warnDays"
            rules={[zodRule(shape.warnDays)]}
          >
            <InputNumber style={NUMBER_STYLE} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Số ngày dùng thử" name="trialDays" rules={[zodRule(shape.trialDays)]}>
            <InputNumber style={NUMBER_STYLE} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Dùng offline tối đa (giờ)"
            name="offlineGraceHours"
            rules={[zodRule(shape.offlineGraceHours)]}
          >
            <InputNumber style={NUMBER_STYLE} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Chu kỳ heartbeat (phút)"
            name="heartbeatIntervalMinutes"
            rules={[zodRule(shape.heartbeatIntervalMinutes)]}
          >
            <InputNumber style={NUMBER_STYLE} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Số máy tối đa mặc định"
            name="defaultMaxDevices"
            rules={[zodRule(shape.defaultMaxDevices)]}
          >
            <InputNumber style={NUMBER_STYLE} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Khi tài khoản đăng nhập ở máy khác"
            name="sessionPolicy"
            rules={[zodRule(shape.sessionPolicy)]}
          >
            <Select options={SESSION_POLICY_OPTIONS} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Tiền tố mã chuyển khoản"
            name="transferCodePrefix"
            extra="2 đến 10 chữ cái không dấu hoặc chữ số, ví dụ LIC."
            rules={[zodRule(shape.transferCodePrefix)]}
          >
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Bắt buộc ảnh biên lai khi xác nhận đơn"
            name="requireReceiptImage"
            valuePropName="checked"
            rules={[zodRule(shape.requireReceiptImage)]}
          >
            <Switch />
          </Form.Item>
        </Col>
      </Row>
      <SaveButton loading={saving} />
    </Form>
  );
}

/** Card "License" (FR-132): tám tham số license. */
export function LicenseCard() {
  const license = useSettings('license');
  return (
    <Card title="License">
      <SettingsQueryBody query={license}>
        {(data) => <LicenseForm license={data} />}
      </SettingsQueryBody>
    </Card>
  );
}
