import { Flex, Typography } from 'antd';
import { BankCard } from './bank-card';
import { CompanyCard } from './company-card';
import { LicenseCard } from './license-card';
import { PublicKeyCard } from './public-key-card';
import { SmtpCard } from './smtp-card';

const { Title } = Typography;

/**
 * Trang Cấu hình (chỉ ADMIN, UX mục 3.12): mỗi nhóm một Card, tải và lưu riêng. Chưa có xem trước
 * QR mẫu (Story 2.8) và nội dung khóa công khai (Story 3.1).
 */
export function SettingsPage() {
  return (
    <>
      <Title level={3}>Cấu hình</Title>
      <Flex vertical gap={16} style={{ maxWidth: 960 }}>
        <CompanyCard />
        <BankCard />
        <LicenseCard />
        <SmtpCard />
        <PublicKeyCard />
      </Flex>
    </>
  );
}
