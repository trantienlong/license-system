import { AdminRole, OrderStatus, type OrderListItem } from '@license-system/shared';
import { App, Button, Space } from 'antd';
import { useState } from 'react';
import { useCancelOrder, useDownloadReceiptPdf } from '../api/orders';
import { useMe } from '../hooks/use-me';
import { apiErrorMessage } from '../utils/api-error';
import { OrderConfirmModal } from './order-confirm-modal';
import { OrderVoidModal, VOID_BUTTON } from './order-void-modal';
import { QrModal } from './qr-modal';
import { ReceiptImageModal } from './receipt-image-modal';

const CANCEL_BUTTON = 'Hủy đơn';
const CANCELLED_MESSAGE = 'Đã hủy đơn.';

/** Hộp đang mở của dòng đơn. */
type OpenDialog = 'qr' | 'confirm' | 'void' | 'image' | null;

export interface OrderActionsProps {
  order: OrderListItem;
}

/**
 * Cột Thao tác của một đơn (Story 2.12, UX 3.5), dùng chung cho tab Giao dịch của khách và trang Đơn
 * hàng. Nút theo trạng thái và vai trò:
 * - `PENDING`: [Xem QR] (Modal QR, Story 2.8), [Xác nhận đã thu] (hộp xác nhận có khối tóm tắt, Story
 *   2.9), [Hủy đơn] (hộp xác nhận, Story 2.7).
 * - `COMPLETED`: [Tải phiếu thu PDF] (Story 2.13); [Hủy giao dịch] chỉ ADMIN (Story 2.11).
 * - `VOIDED`: [Tải phiếu thu PDF] (phiếu in dấu "ĐÃ HỦY").
 * - Đơn có ảnh biên lai: [Xem ảnh biên lai]. `CANCELLED` không có nút nào khác.
 * Thao tác ghi xong thì mọi query đơn và khách tải lại (bảng và đầu trang khách).
 */
export function OrderActions({ order }: OrderActionsProps) {
  const { message, modal } = App.useApp();
  const isAdmin = useMe()?.role === AdminRole.ADMIN;
  const cancel = useCancelOrder();
  const pdf = useDownloadReceiptPdf();
  const [open, setOpen] = useState<OpenDialog>(null);
  const close = () => setOpen(null);

  const pending = order.status === OrderStatus.PENDING;
  const completed = order.status === OrderStatus.COMPLETED;
  const hasReceipt = completed || order.status === OrderStatus.VOIDED;

  const showError = (err: unknown) => void message.error(apiErrorMessage(err));

  const confirmCancel = () => {
    modal.confirm({
      title: `Hủy đơn ${order.transferCode}?`,
      okText: CANCEL_BUTTON,
      okButtonProps: { danger: true },
      cancelText: 'Đóng',
      onOk: () =>
        cancel.mutateAsync(order.id).then(() => void message.success(CANCELLED_MESSAGE), showError),
    });
  };

  const downloadPdf = () => {
    pdf.mutate(order, { onError: showError });
  };

  return (
    <>
      <Space size={4} wrap>
        {pending && (
          <Button size="small" onClick={() => setOpen('qr')}>
            Xem QR
          </Button>
        )}
        {pending && (
          <Button size="small" onClick={() => setOpen('confirm')}>
            Xác nhận đã thu
          </Button>
        )}
        {pending && (
          <Button size="small" onClick={confirmCancel}>
            {CANCEL_BUTTON}
          </Button>
        )}
        {hasReceipt && (
          <Button size="small" loading={pdf.isPending} onClick={downloadPdf}>
            Tải phiếu thu PDF
          </Button>
        )}
        {completed && isAdmin && (
          <Button size="small" onClick={() => setOpen('void')}>
            {VOID_BUTTON}
          </Button>
        )}
        {order.hasReceiptImage && (
          <Button size="small" onClick={() => setOpen('image')}>
            Xem ảnh biên lai
          </Button>
        )}
      </Space>
      {open === 'qr' && <QrModal orderId={order.id} onClose={close} />}
      {open === 'confirm' && <OrderConfirmModal orderId={order.id} onClose={close} />}
      {open === 'void' && <OrderVoidModal order={order} onClose={close} />}
      {open === 'image' && <ReceiptImageModal order={order} onClose={close} />}
    </>
  );
}
