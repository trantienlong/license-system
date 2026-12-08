import { App, Button, Card, Input } from 'antd';

export interface PublicKeyCardProps {
  /** Khóa công khai Ed25519 (PEM). Story 3.1 lấy từ `GET /settings/public-key`; chưa có thì rỗng. */
  publicKey?: string;
}

/** Card "Khóa công khai" (FR-134): ô chỉ đọc và nút sao chép. Không bao giờ hiện khóa bí mật. */
export function PublicKeyCard({ publicKey = '' }: PublicKeyCardProps) {
  const { message } = App.useApp();

  const copy = () => {
    navigator.clipboard.writeText(publicKey).then(
      () => void message.success('Đã sao chép khóa công khai.'),
      () => void message.error('Không sao chép được. Chọn nội dung rồi sao chép thủ công.'),
    );
  };

  return (
    <Card title="Khóa công khai">
      <Input.TextArea
        readOnly
        aria-label="Khóa công khai"
        value={publicKey}
        placeholder="Chưa có khóa công khai."
        autoSize={{ minRows: 3 }}
        style={{ fontFamily: 'monospace' }}
      />
      <Button disabled={publicKey === ''} onClick={copy} style={{ marginTop: 12 }}>
        Sao chép
      </Button>
    </Card>
  );
}
