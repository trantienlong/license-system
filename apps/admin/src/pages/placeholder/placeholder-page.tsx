import { Typography } from 'antd';

const { Title, Paragraph } = Typography;

export interface PlaceholderPageProps {
  title: string;
}

/** Trang giữ chỗ cho các trang chưa làm. Story sau thay bằng trang thật. */
export function PlaceholderPage({ title }: PlaceholderPageProps) {
  return (
    <>
      <Title level={3}>{title}</Title>
      <Paragraph>Trang đang được xây dựng.</Paragraph>
    </>
  );
}
