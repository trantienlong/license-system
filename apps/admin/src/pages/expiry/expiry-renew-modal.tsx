import { App } from 'antd';
import { useEffect } from 'react';
import { useCustomer } from '../../api/customers';
import { apiErrorMessage } from '../../utils/api-error';
import { RenewModal } from '../customers/renew-modal';

export interface ExpiryRenewModalProps {
  customerId: string;
  open: boolean;
  onClose: () => void;
}

/**
 * [Gia hạn] của một dòng trên Lịch hết hạn (Story 6.4): tải chi tiết khách (`GET /customers/:id`, cần
 * `firstActivatedAt`) rồi mở nguyên `RenewModal` của Story 2.9. Tải lỗi (ví dụ khách vừa bị xóa) thì
 * báo lỗi và đóng. Nơi gọi giữ component này sau khi đóng (chỉ đặt `open` false): Modal QR của
 * "Tạo đơn chờ thanh toán" nằm trong `RenewModal` và mở ngay sau khi Modal Gia hạn đóng. Mỗi lần
 * bấm [Gia hạn] nơi gọi mount lại component (đổi `key`), nên chi tiết được tải lại, kể cả sau lỗi.
 */
export function ExpiryRenewModal({ customerId, open, onClose }: ExpiryRenewModalProps) {
  const customer = useCustomer(customerId);
  const { message } = App.useApp();
  // Đang tải lại (lúc mount) thì chờ kết quả, không báo lỗi cũ của cache.
  const failed = open && customer.isError && !customer.isFetching;

  useEffect(() => {
    if (failed) {
      void message.error(apiErrorMessage(customer.error));
      onClose();
    }
  }, [failed, customer.error, message, onClose]);

  if (!customer.data) {
    return null;
  }
  return <RenewModal customer={customer.data} open={open} onClose={onClose} />;
}
