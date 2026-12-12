import {
  orderCreateSchema,
  orderPaymentSchema,
  orderQuoteSchema,
  type OrderConfirmPreview,
  type OrderCreateInput,
  type OrderItem,
  type OrderPaymentInfo,
  type OrderPaymentInput,
  type OrderQuoteInput,
  type OrderQuoteResult,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toFormData } from './form-data';
import { http } from './http';
import { fetchImageDataUrl } from './image';

const ORDERS_KEY = 'orders';
/** Khóa query của khách: xác nhận đổi hạn, trạng thái khách nên tải lại cả danh sách và chi tiết. */
const CUSTOMERS_KEY = 'customers';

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

/**
 * `POST /orders`: đơn chờ thanh toán cho khách có sẵn (JSON, không có `payment`). Body đi qua
 * `orderCreateSchema` (mã giảm giá trim, chữ hoa; id chữ thường).
 */
export async function createOrder(input: OrderCreateInput): Promise<OrderItem> {
  const { data } = await http.post<OrderItem>('/orders', orderCreateSchema.parse(input));
  return data;
}

export interface ConfirmedOrderInput {
  /** Điều khoản + khách + `payment` (Story 2.9: tạo và xác nhận trong một request). */
  input: OrderCreateInput;
  receiptImage?: File;
}

/**
 * `POST /orders?confirm=true` (Gia hạn nhanh, Story 2.9): tạo đơn và xác nhận đã thu trong một
 * request, multipart (`payment[amountReceived]`…, ảnh ở `receiptImage`). Trả đơn đã hoàn tất.
 */
export async function createConfirmedOrder({
  input,
  receiptImage,
}: ConfirmedOrderInput): Promise<OrderItem> {
  const { data } = await http.post<OrderItem>(
    '/orders',
    toFormData(orderCreateSchema.parse(input), receiptImage),
    { params: { confirm: 'true' } },
  );
  return data;
}

export interface ConfirmOrderInput {
  id: string;
  payment: OrderPaymentInput;
  receiptImage?: File;
}

/**
 * `POST /orders/:id/confirm` (Story 2.9): xác nhận đã thu đơn chờ, multipart phẳng
 * (`amountReceived`, `paymentMethod`, `paidAt`, `receiptImage`). Trả đơn đã hoàn tất.
 */
export async function confirmOrder({
  id,
  payment,
  receiptImage,
}: ConfirmOrderInput): Promise<OrderItem> {
  const { data } = await http.post<OrderItem>(
    `/orders/${id}/confirm`,
    toFormData(orderPaymentSchema.parse(payment), receiptImage),
  );
  return data;
}

/**
 * `GET /orders/:id/confirm-preview`: tóm tắt đơn chờ (khách, gói, tiền, hạn trước → sau nếu xác nhận
 * ngay) cho hộp xác nhận. Đơn không còn chờ: 409 `ORDER_NOT_PENDING`.
 */
export async function fetchOrderConfirmPreview(id: string): Promise<OrderConfirmPreview> {
  const { data } = await http.get<OrderConfirmPreview>(`/orders/${id}/confirm-preview`);
  return data;
}

/** Tóm tắt xác nhận của đơn `id`; `null` (hộp đóng) thì không gọi API. */
export function useOrderConfirmPreview(id: string | null) {
  return useQuery({
    queryKey: [ORDERS_KEY, id, 'confirm-preview'],
    queryFn: () =>
      id === null ? Promise.reject(new Error('Chưa có đơn')) : fetchOrderConfirmPreview(id),
    enabled: id !== null,
    // Hạn sau tính theo lúc mở hộp: mở lại thì tính lại.
    gcTime: 0,
  });
}

/** Sau mỗi thao tác ghi đơn, tải lại mọi query đơn và khách (hạn, trạng thái, danh sách). */
function useInvalidateOrders() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [ORDERS_KEY] }),
      queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] }),
    ]);
}

/*
 * `onSuccess` không trả promise tải lại: TanStack Query sẽ chờ mọi query đơn tải lại xong (đơn vừa
 * hoàn tất thì `confirm-preview`, `payment-info`, `qr` trả 409) rồi mới gọi callback của `mutate`
 * (toast, đóng hộp), làm hộp hiện lỗi "không còn chờ" trước khi đóng.
 */
export function useCreateOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: createOrder,
    onSuccess: () => {
      void invalidate();
    },
  });
}

export function useCreateConfirmedOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: createConfirmedOrder,
    onSuccess: () => {
      void invalidate();
    },
  });
}

export function useConfirmOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: confirmOrder,
    onSuccess: () => {
      void invalidate();
    },
  });
}
