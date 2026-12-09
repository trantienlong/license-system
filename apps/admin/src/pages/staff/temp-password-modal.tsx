import { App, Button, Modal, Space, Typography } from 'antd';

const { Paragraph, Text } = Typography;

export const ONE_TIME_NOTE =
  'Mật khẩu chỉ hiện một lần. Nhân viên phải đổi mật khẩu khi đăng nhập.';

export interface TempPasswordModalProps {
  fullName: string;
  tempPassword: string;
  onClose: () => void;
}

/**
 * Hiện mật khẩu tạm vừa reset, một lần (UX 3.12). Trang chỉ render modal khi có mật khẩu và gỡ nó
 * khi đóng, nên mật khẩu không còn trong DOM sau đó.
 */
export function TempPasswordModal({ fullName, tempPassword, onClose }: TempPasswordModalProps) {
  const { message } = App.useApp();

  const copy = () => {
    navigator.clipboard.writeText(tempPassword).then(
      () => void message.success('Đã sao chép mật khẩu tạm.'),
      () => void message.error('Không sao chép được. Chọn mật khẩu rồi sao chép thủ công.'),
    );
  };

  return (
    <Modal
      open
      title={`Mật khẩu tạm của ${fullName}`}
      onCancel={onClose}
      maskClosable={false}
      footer={
        <Button type="primary" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <Space align="center" size={12} wrap>
        <Text strong style={{ fontFamily: 'monospace', fontSize: 20 }} data-testid="temp-password">
          {tempPassword}
        </Text>
        <Button onClick={copy}>Sao chép</Button>
      </Space>
      <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
        {ONE_TIME_NOTE}
      </Paragraph>
    </Modal>
  );
}
