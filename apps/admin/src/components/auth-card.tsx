import { Card, Typography, theme } from 'antd';
import type { ReactNode } from 'react';

const { Title, Text } = Typography;

/**
 * Khung của các trang chưa đăng nhập (đăng nhập, quên và đặt lại mật khẩu): Card rộng tối đa 400px
 * giữa màn hình, tiêu đề và dòng "License Admin".
 */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: token.colorBgLayout,
      }}
    >
      <Card style={{ width: '100%', maxWidth: 400 }}>
        <Title level={3} style={{ marginBottom: 0 }}>
          {title}
        </Title>
        <Text type="secondary">License Admin</Text>
        {children}
      </Card>
    </div>
  );
}
