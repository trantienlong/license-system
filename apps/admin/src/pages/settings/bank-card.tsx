import { bankSettingsSchema, type BankSettings } from '@license-system/shared';
import { Alert, Card, Form, Input, Select } from 'antd';
import { useBanks, useSettings } from '../../api/settings';
import { apiErrorMessage } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { shape } = bankSettingsSchema;

interface BankFormValues {
  /** undefined khi chưa chọn ngân hàng, để Select hiện placeholder. */
  bin?: string;
  accountNo: string;
  accountName: string;
}

function toBankValues({ bin, accountNo, accountName }: BankSettings): BankFormValues {
  return { bin: bin === '' ? undefined : bin, accountNo, accountName };
}

function BankForm({ bank }: { bank: BankSettings }) {
  const banks = useBanks();
  const { form, save, saving } = useSettingsForm('bank', toBankValues);
  const options = (banks.data ?? []).map((item) => ({
    value: item.bin,
    label: `${item.shortName} - ${item.name}`,
  }));

  return (
    <Form<BankFormValues>
      name="bank-settings"
      form={form}
      layout="vertical"
      requiredMark={false}
      initialValues={toBankValues(bank)}
      onFinish={save}
    >
      {banks.isError && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(banks.error)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Form.Item label="Ngân hàng" name="bin" rules={[zodRule(shape.bin)]}>
        <Select
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="Chọn ngân hàng"
          options={options}
          loading={banks.isLoading}
        />
      </Form.Item>
      <Form.Item label="Số tài khoản" name="accountNo" rules={[zodRule(shape.accountNo)]}>
        <Input />
      </Form.Item>
      <Form.Item label="Tên chủ tài khoản" name="accountName" rules={[zodRule(shape.accountName)]}>
        <Input />
      </Form.Item>
      <SaveButton loading={saving} />
    </Form>
  );
}

/**
 * Card "Ngân hàng" (FR-131): ngân hàng theo danh sách BIN, số tài khoản, chủ tài khoản. Khối xem
 * trước QR mẫu thuộc Story 2.8, chưa hiện ở đây.
 */
export function BankCard() {
  const bank = useSettings('bank');
  return (
    <Card title="Ngân hàng">
      <SettingsQueryBody query={bank}>{(data) => <BankForm bank={data} />}</SettingsQueryBody>
    </Card>
  );
}
