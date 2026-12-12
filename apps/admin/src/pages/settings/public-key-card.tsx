import type { LicensePublicKey } from '@license-system/shared';
import { App, Button, Card, Input, Typography } from 'antd';
import { useLicensePublicKey } from '../../api/settings';
import { SettingsQueryBody } from './settings-query-body';

const { Text } = Typography;

const COPY_FAILED_MESSAGE = 'Không sao chép được. Chọn nội dung rồi sao chép thủ công.';

function PublicKeyBody({ value }: { value: LicensePublicKey }) {
  const { message } = App.useApp();

  const copy = () => {
    if (!navigator.clipboard) {
      void message.error(COPY_FAILED_MESSAGE);
      return;
    }
    navigator.clipboard.writeText(value.publicKey).then(
      () => void message.success('Đã sao chép khóa công khai.'),
      () => void message.error(COPY_FAILED_MESSAGE),
    );
  };

  return (
    <>
      <Text type="secondary">{`Mã khóa (kid): ${value.kid}`}</Text>
      <Input.TextArea
        readOnly
        aria-label="Khóa công khai"
        value={value.publicKey}
        autoSize={{ minRows: 1 }}
        style={{ fontFamily: 'monospace', marginTop: 8 }}
      />
      <Button onClick={copy} style={{ marginTop: 12 }}>
        Sao chép
      </Button>
    </>
  );
}

/**
 * Card "Khóa công khai" (FR-134, UX 3.12): `kid` và khóa công khai Ed25519 đang ký license (base64
 * của 32 byte thô, đúng chuỗi phần mềm nhúng, không phải PEM) từ `GET /settings/public-key`, trong ô
 * chỉ đọc kèm nút sao chép. Không bao giờ hiện khóa bí mật.
 */
export function PublicKeyCard() {
  const query = useLicensePublicKey();

  return (
    <Card title="Khóa công khai">
      <SettingsQueryBody query={query}>
        {(publicKey) => <PublicKeyBody value={publicKey} />}
      </SettingsQueryBody>
    </Card>
  );
}
