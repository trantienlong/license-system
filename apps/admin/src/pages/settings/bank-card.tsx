import {
  VIETQR_PREVIEW_AMOUNT,
  VIETQR_PREVIEW_CONTENT,
  bankSettingsSchema,
  formatVnd,
  vietQrPreviewQuerySchema,
  type BankSettings,
  type VietQrPreviewQueryInput,
} from '@license-system/shared';
import { Alert, Card, Flex, Form, Input, Select, Skeleton, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useBanks, useSettings, useVietQrPreview } from '../../api/settings';
import { apiErrorMessage } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';
import { SaveButton } from './save-button';
import { SettingsQueryBody } from './settings-query-body';
import { useSettingsForm } from './use-settings-form';

const { Text } = Typography;
const { shape } = bankSettingsSchema;

/** Chờ người dùng ngừng gõ rồi mới tải QR mẫu (ms). */
const PREVIEW_DELAY_MS = 300;
/** Kích thước ảnh QR mẫu (px). */
const PREVIEW_SIZE = 200;
const PREVIEW_HINT = 'Chọn ngân hàng và nhập số tài khoản để xem QR mẫu.';
const PREVIEW_CAPTION = `QR mẫu ${formatVnd(VIETQR_PREVIEW_AMOUNT)}, nội dung ${VIETQR_PREVIEW_CONTENT}. Quét thử để kiểm tra người nhận.`;

interface BankFormValues {
  /** undefined khi chưa chọn ngân hàng, để Select hiện placeholder. */
  bin?: string;
  accountNo: string;
  accountName: string;
}

function toBankValues({ bin, accountNo, accountName }: BankSettings): BankFormValues {
  return { bin: bin === '' ? undefined : bin, accountNo, accountName };
}

/**
 * Khối "Xem trước QR mẫu" (Story 1.9 TCCN 4, Story 2.8): QR mẫu tới ngân hàng và số tài khoản đang
 * nhập (chưa cần lưu), tải sau khi ngừng gõ `PREVIEW_DELAY_MS`. Chưa đủ hoặc sai dạng thì chỉ hiện
 * câu hướng dẫn, không gọi API; tải lỗi thì hiện câu lỗi, không có ảnh.
 */
function BankQrPreview() {
  const bin = Form.useWatch<string | undefined>('bin');
  const accountNo = Form.useWatch<string | undefined>('accountNo');
  const [input, setInput] = useState<VietQrPreviewQueryInput | null>(null);
  const preview = useVietQrPreview(input);

  useEffect(() => {
    const timer = setTimeout(() => {
      const parsed = vietQrPreviewQuerySchema.safeParse({ bin, accountNo });
      setInput(parsed.success ? parsed.data : null);
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [bin, accountNo]);

  // Câu hướng dẫn theo giá trị đang có trong ô, không theo `input` (đặt trễ): mở trang có ngân hàng
  // đã lưu thì hiện Skeleton ngay, không chớp câu hướng dẫn trong lúc chờ.
  const ready = vietQrPreviewQuerySchema.safeParse({ bin, accountNo }).success;
  let content;
  if (!ready) {
    content = <Text type="secondary">{PREVIEW_HINT}</Text>;
  } else if (preview.data) {
    content = (
      <Flex vertical gap={8} align="flex-start">
        <img
          alt="QR mẫu"
          src={preview.data}
          width={PREVIEW_SIZE}
          height={PREVIEW_SIZE}
          style={{ display: 'block' }}
        />
        <Text type="secondary">{PREVIEW_CAPTION}</Text>
      </Flex>
    );
  } else if (preview.isError) {
    content = <Text type="danger">{apiErrorMessage(preview.error)}</Text>;
  } else {
    content = <Skeleton.Image active style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }} />;
  }

  return <Form.Item label="Xem trước QR mẫu">{content}</Form.Item>;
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
      <BankQrPreview />
      <SaveButton loading={saving} />
    </Form>
  );
}

/**
 * Card "Ngân hàng" (FR-131): ngân hàng theo danh sách BIN, số tài khoản, chủ tài khoản, và khối xem
 * trước QR mẫu theo giá trị đang nhập (`GET /vietqr/preview.png`, Story 2.8).
 */
export function BankCard() {
  const bank = useSettings('bank');
  return (
    <Card title="Ngân hàng">
      <SettingsQueryBody query={bank}>{(data) => <BankForm bank={data} />}</SettingsQueryBody>
    </Card>
  );
}
