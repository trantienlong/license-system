import { ErrorCode, formatVnd } from '@license-system/shared';
import { Alert, App, Button, Descriptions, Flex, Modal, Space, Spin, Typography } from 'antd';
import { useState } from 'react';
import { useOrderPaymentInfo, useOrderQrImage } from '../api/orders';
import { apiErrorCode, apiErrorMessage } from '../utils/api-error';
import { OrderConfirmModal } from './order-confirm-modal';

const { Text } = Typography;

export const QR_MODAL_TITLE = 'Mã QR thanh toán';
/** Kích thước ảnh QR trong Modal (UX 3.7). */
const QR_IMAGE_SIZE = 280;
const COPY_FAILED_MESSAGE = 'Không sao chép được. Chọn nội dung rồi sao chép thủ công.';

export interface QrModalProps {
  /** Đơn chờ cần hiện QR; `null` thì Modal đóng và không gọi API. */
  orderId: string | null;
  onClose: () => void;
}

/**
 * Modal QR của một đơn chờ (UX 3.7, FR-42): ảnh VietQR 280px của `GET /orders/:id/qr.png`, ngân hàng
 * nhận, số tài khoản, chủ tài khoản, số tiền, nội dung (mã chuyển khoản), ba nút sao chép, nút tải
 * ảnh PNG và nút [Xác nhận đã thu] (Story 2.9: mở hộp xác nhận; xác nhận xong đóng cả hai). Đơn không
 * còn chờ hoặc chưa cấu hình ngân hàng thì hiện câu lỗi của API, không có ảnh; chưa cấu hình ngân
 * hàng vẫn xác nhận được (khách trả tiền mặt), lỗi khác thì nút xác nhận bị tắt.
 */
export function QrModal({ orderId, onClose }: QrModalProps) {
  const info = useOrderPaymentInfo(orderId);
  const qr = useOrderQrImage(orderId);
  const { message } = App.useApp();
  /** Đơn đang mở hộp xác nhận; khác `orderId` (Modal đã chuyển đơn / đóng) thì coi như đóng. */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const copy = (value: string, label: string) => {
    if (!navigator.clipboard) {
      void message.error(COPY_FAILED_MESSAGE);
      return;
    }
    navigator.clipboard.writeText(value).then(
      () => void message.success(`Đã sao chép ${label}.`),
      () => void message.error(COPY_FAILED_MESSAGE),
    );
  };

  const copyButton = (value: string, label: string) => (
    <Button size="small" aria-label={`Sao chép ${label}`} onClick={() => copy(value, label)}>
      Sao chép
    </Button>
  );

  let body;
  if (info.isError) {
    body = <Alert type="error" showIcon title={apiErrorMessage(info.error)} />;
  } else if (!info.data) {
    body = (
      <Flex justify="center" style={{ padding: 24 }}>
        <Spin />
      </Flex>
    );
  } else {
    const { transferCode, amountDue, bank } = info.data;
    // Lỗi xét trước dữ liệu: tải lại lỗi thì TanStack Query vẫn giữ ảnh cũ trong `data`.
    let image;
    if (qr.isError) {
      image = <Alert type="error" showIcon title={apiErrorMessage(qr.error)} />;
    } else if (qr.data) {
      image = (
        <img
          alt={`Mã VietQR ${transferCode}`}
          src={qr.data}
          width={QR_IMAGE_SIZE}
          height={QR_IMAGE_SIZE}
          style={{ display: 'block' }}
        />
      );
    } else {
      image = (
        <Flex
          align="center"
          justify="center"
          style={{ width: QR_IMAGE_SIZE, height: QR_IMAGE_SIZE }}
        >
          <Spin />
        </Flex>
      );
    }
    body = (
      <Flex vertical align="center" gap={16}>
        {image}
        <Descriptions
          column={1}
          size="small"
          bordered
          style={{ width: '100%' }}
          items={[
            { key: 'bank', label: 'Ngân hàng', children: bank.bankName },
            {
              key: 'accountNo',
              label: 'Số tài khoản',
              children: (
                <Space wrap>
                  <Text>{bank.accountNo}</Text>
                  {copyButton(bank.accountNo, 'số tài khoản')}
                </Space>
              ),
            },
            { key: 'accountName', label: 'Chủ tài khoản', children: bank.accountName },
            {
              key: 'amount',
              label: 'Số tiền',
              children: (
                <Space wrap>
                  <Text>{formatVnd(amountDue)}</Text>
                  {copyButton(String(amountDue), 'số tiền')}
                </Space>
              ),
            },
            {
              key: 'content',
              label: 'Nội dung',
              children: (
                <Space wrap>
                  <Text strong>{transferCode}</Text>
                  {copyButton(transferCode, 'nội dung')}
                </Space>
              ),
            },
          ]}
        />
      </Flex>
    );
  }

  // Link tải chỉ có khi đã có cả ảnh và mã chuyển khoản (tên file `{mã}.png`) và lần tải gần nhất
  // không lỗi (lỗi thì `data` cũ có thể là QR của đơn đã hủy / hoàn tất).
  const download =
    qr.data && info.data && !qr.isError && !info.isError
      ? { href: qr.data, download: `${info.data.transferCode}.png` }
      : null;

  const confirmDisabled =
    info.isError && apiErrorCode(info.error) !== ErrorCode.BANK_NOT_CONFIGURED;

  return (
    <>
      <Modal
        open={orderId !== null}
        title={QR_MODAL_TITLE}
        onCancel={onClose}
        footer={
          <Space>
            <Button
              href={download?.href}
              download={download?.download}
              disabled={download === null}
            >
              Tải ảnh QR
            </Button>
            <Button onClick={onClose}>Đóng</Button>
            <Button
              type="primary"
              disabled={confirmDisabled}
              onClick={() => setConfirmingId(orderId)}
            >
              Xác nhận đã thu
            </Button>
          </Space>
        }
      >
        {body}
      </Modal>
      <OrderConfirmModal
        orderId={confirmingId !== null && confirmingId === orderId ? orderId : null}
        onClose={() => setConfirmingId(null)}
        onConfirmed={onClose}
      />
    </>
  );
}
