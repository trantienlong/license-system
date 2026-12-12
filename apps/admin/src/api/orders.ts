import {
  orderQuoteSchema,
  type OrderPaymentInfo,
  type OrderQuoteInput,
  type OrderQuoteResult,
} from '@license-system/shared';
import { useQuery } from '@tanstack/react-query';
import { http } from './http';
import { fetchImageDataUrl } from './image';

const ORDERS_KEY = 'orders';

/**
 * `POST /orders/quote`: giá gốc, tiền giảm, số phải trả và hạn trước → sau. Không ghi gì. Body đi
 * qua `orderQuoteSchema` (mã giảm giá trim, chữ hoa; id chữ thường; khóa lạ bị bỏ).
 */
export async function quoteOrder(input: OrderQuoteInput): Promise<OrderQuoteResult> {
  const { data } = await http.post<OrderQuoteResult>(
    '/orders/quote',
    orderQuoteSchema.parse(input),
  );
  return data;
}

/**
 * Báo giá của điều khoản đã đủ; `null` (điều khoản chưa đủ) thì không gọi API. Không tự thử lại khi
 * lỗi: mã giảm giá không dùng được (422) là kết quả thật, hiện ngay dưới ô mã.
 */
export function useOrderQuote(input: OrderQuoteInput | null) {
  return useQuery({
    queryKey: [ORDERS_KEY, 'quote', input],
    queryFn: () =>
      input === null ? Promise.reject(new Error('Chưa đủ điều khoản')) : quoteOrder(input),
    enabled: input !== null,
    retry: false,
  });
}

/**
 * `GET /orders/:id/payment-info`: ngân hàng nhận, số phải trả và mã chuyển khoản của đơn chờ (Modal
 * QR). Đơn không còn chờ: 409 `ORDER_NOT_PENDING`; chưa cấu hình ngân hàng: 409 `BANK_NOT_CONFIGURED`.
 */
export async function fetchOrderPaymentInfo(id: string): Promise<OrderPaymentInfo> {
  const { data } = await http.get<OrderPaymentInfo>(`/orders/${id}/payment-info`);
  return data;
}

/** `GET /orders/:id/qr.png` dạng data URL (cần Bearer nên không dùng thẳng làm `src`). */
export function fetchOrderQrImage(id: string): Promise<string> {
  return fetchImageDataUrl(`/orders/${id}/qr.png`);
}

/** Thông tin chuyển khoản của đơn `id`; `null` (Modal đóng) thì không gọi API. */
export function useOrderPaymentInfo(id: string | null) {
  return useQuery({
    queryKey: [ORDERS_KEY, id, 'payment-info'],
    queryFn: () =>
      id === null ? Promise.reject(new Error('Chưa có đơn')) : fetchOrderPaymentInfo(id),
    enabled: id !== null,
  });
}

/** Ảnh VietQR (data URL) của đơn `id`; `null` (Modal đóng) thì không gọi API. */
export function useOrderQrImage(id: string | null) {
  return useQuery({
    queryKey: [ORDERS_KEY, id, 'qr'],
    queryFn: () => (id === null ? Promise.reject(new Error('Chưa có đơn')) : fetchOrderQrImage(id)),
    enabled: id !== null,
  });
}
