import type { OrderListItem } from '@license-system/shared';
import { Alert, Button, Modal, Skeleton } from 'antd';
import { useOrderReceiptImage } from '../api/orders';
import { apiErrorMessage } from '../utils/api-error';

export interface ReceiptImageModalProps {
  order: Pick<OrderListItem, 'id' | 'transferCode'>;
  onClose: () => void;
}

/**
 * Ảnh biên lai của một đơn (Story 2.12): tải `GET /orders/:id/receipt-image` (cần Bearer) khi mở,
 * Skeleton khi đang tải, câu lỗi của API khi lỗi. Nơi gọi render khi mở và gỡ khi đóng.
 */
export function ReceiptImageModal({ order, onClose }: ReceiptImageModalProps) {
  const image = useOrderReceiptImage(order.id);
  const title = `Ảnh biên lai ${order.transferCode}`;

  let body;
  if (image.isError) {
    body = <Alert type="error" showIcon title={apiErrorMessage(image.error)} />;
  } else if (image.data) {
    body = <img alt={title} src={image.data} style={{ display: 'block', maxWidth: '100%' }} />;
  } else {
    body = <Skeleton active title={false} paragraph={{ rows: 6 }} />;
  }

  return (
    <Modal open title={title} onCancel={onClose} footer={<Button onClick={onClose}>Đóng</Button>}>
      {body}
    </Modal>
  );
}
