import { Card, Typography } from 'antd';
import type { ReactNode } from 'react';

const { Title, Text } = Typography;

/**
 * Khung của các trang chưa đăng nhập (đăng nhập, quên và đặt lại mật khẩu): bên trái là khối giới
 * thiệu "License Admin" (ẩn trên màn hình hẹp), bên phải là Card rộng tối đa 420px chứa tiêu đề và
 * biểu mẫu. Kiểu dáng ở `src/styles/app.css` (`.auth-*`).
 */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <aside className="auth-hero">
        <div className="auth-hero-brand">
          <span className="app-brand-mark" aria-hidden="true">
            L
          </span>
          <span>License Admin</span>
        </div>
        <div>
          <h2 className="auth-hero-title">Quản lý bản quyền phần mềm AI Video Factory</h2>
          <p className="auth-hero-text">
            Tạo khách, bán gói, xác nhận thu tiền và theo dõi thời hạn sử dụng ở cùng một nơi.
          </p>
          <ul className="auth-hero-points">
            <li>Kích hoạt và gia hạn chỉ trong vài giây</li>
            <li>Thanh toán VietQR, phiếu thu PDF</li>
            <li>Thống kê doanh thu, sử dụng và hoa hồng</li>
          </ul>
        </div>
        <div className="auth-hero-foot">Phiên bản quản trị nội bộ</div>
      </aside>
      <main className="auth-form-side">
        <Card className="auth-card">
          <Title level={3} style={{ marginBottom: 4 }}>
            {title}
          </Title>
          <Text type="secondary">Trang quản trị bản quyền</Text>
          {children}
        </Card>
      </main>
    </div>
  );
}
