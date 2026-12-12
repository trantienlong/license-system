import { formatVnd } from '@license-system/shared';
import { Card, Flex, Typography } from 'antd';
import { formatVnDate } from '../utils/vn-time';

const { Text } = Typography;

export interface OrderSummaryProps {
  customerName: string;
  customerCode: string;
  /** Tên gói, hoặc "15 ngày" khi tự nhập thời hạn. */
  termsLabel: string;
  listPrice: number;
  discountAmount: number;
  amountReceived: number;
  /** Hạn hiện tại (ISO); null khi khách chưa kích hoạt. */
  prevExpiresAt: string | null;
  newExpiresAt: string;
}

/**
 * Khối tóm tắt trước khi xác nhận đã thu (UX 1 nguyên tắc 1, UX 3.6): khách, gói và giá, giảm (khi
 * có), thực thu, hạn hiện tại → hạn mới.
 */
export function OrderSummary({
  customerName,
  customerCode,
  termsLabel,
  listPrice,
  discountAmount,
  amountReceived,
  prevExpiresAt,
  newExpiresAt,
}: OrderSummaryProps) {
  const prev = prevExpiresAt === null ? 'Chưa kích hoạt' : formatVnDate(prevExpiresAt);
  return (
    <Card size="small" style={{ marginBottom: 16 }}>
      <Flex vertical gap={4}>
        <Text>
          Khách: {customerName} ({customerCode})
        </Text>
        <Text>
          Gói: {termsLabel} — {formatVnd(listPrice)}
        </Text>
        {discountAmount > 0 && <Text>Giảm: {formatVnd(discountAmount)}</Text>}
        <Text strong>Thực thu: {formatVnd(amountReceived)}</Text>
        <Text>
          Hạn hiện tại: {prev} → Hạn mới: {formatVnDate(newExpiresAt)}
        </Text>
      </Flex>
    </Card>
  );
}
