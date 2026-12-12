import {
  customerOrdersQuerySchema,
  orderCreateSchema,
  orderListQuerySchema,
  orderPaymentSchema,
  orderQuoteSchema,
  orderVoidSchema,
  type CustomerOrdersQueryInput,
  type OrderConfirmPreview,
  type OrderCreateInput,
  type OrderItem,
  type OrderListItem,
  type OrderListQueryInput,
  type OrderPaymentInfo,
  type OrderPaymentInput,
  type OrderQuoteInput,
  type OrderQuoteResult,
  type OrderVoidInput,
  type Paginated,
} from '@license-system/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { saveBlob } from '../utils/save-blob';
import { toFormData } from './form-data';
import { http } from './http';
import { fetchBlob, fetchImageDataUrl } from './image';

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

/**
 * `GET /orders` (Story 2.12): một trang đơn trong phạm vi khớp bộ lọc, mới nhất trước. Query đi qua
 * `orderListQuerySchema` (mặc định trang 1, 20 dòng, lọc ngày theo ngày tạo; id chữ thường).
 */
export async function fetchOrders(query: OrderListQueryInput): Promise<Paginated<OrderListItem>> {
  const { data } = await http.get<Paginated<OrderListItem>>('/orders', {
    params: orderListQuerySchema.parse(query),
  });
  return data;
}

/** Một trang đơn (trang Đơn hàng). Đổi trang hoặc bộ lọc thì bảng giữ dữ liệu cũ tới khi có mới. */
export function useOrders(query: OrderListQueryInput) {
  return useQuery({
    queryKey: [ORDERS_KEY, 'list', query],
    queryFn: () => fetchOrders(query),
    placeholderData: keepPreviousData,
  });
}

/** `GET /customers/:id/orders` (Story 2.12): lịch sử giao dịch của một khách, mới nhất trước. */
export async function fetchCustomerOrders(
  customerId: string,
  query: CustomerOrdersQueryInput,
): Promise<Paginated<OrderListItem>> {
  const { data } = await http.get<Paginated<OrderListItem>>(`/customers/${customerId}/orders`, {
    params: customerOrdersQuerySchema.parse(query),
  });
  return data;
}

/**
 * Một trang lịch sử giao dịch của khách (tab Giao dịch). Khóa nằm dưới `orders` nên mọi thao tác ghi
 * đơn tải lại bảng.
 */
export function useCustomerOrders(customerId: string, query: CustomerOrdersQueryInput) {
  return useQuery({
    queryKey: [ORDERS_KEY, 'customer', customerId, query],
    queryFn: () => fetchCustomerOrders(customerId, query),
    placeholderData: keepPreviousData,
  });
}

/** `GET /orders/:id/receipt-image` dạng data URL (cần Bearer nên không dùng thẳng làm `src`). */
export function fetchOrderReceiptImage(id: string): Promise<string> {
  return fetchImageDataUrl(`/orders/${id}/receipt-image`);
}

/**
 * Ảnh biên lai (data URL) của đơn `id`; `null` (hộp đóng) thì không gọi API. Không giữ trong cache
 * sau khi hộp đóng: ảnh có thể tới 5 MB.
 */
export function useOrderReceiptImage(id: string | null) {
  return useQuery({
    queryKey: [ORDERS_KEY, id, 'receipt-image'],
    queryFn: () =>
      id === null ? Promise.reject(new Error('Chưa có đơn')) : fetchOrderReceiptImage(id),
    enabled: id !== null,
    gcTime: 0,
  });
}

/** Đơn cần tải phiếu thu: id và tên file (số phiếu thu, không có thì mã chuyển khoản). */
export type ReceiptPdfOrder = Pick<OrderItem, 'id' | 'receiptNo' | 'transferCode'>;

/**
 * `GET /orders/:id/receipt.pdf` (Story 2.13, cần Bearer nên tải bằng `fetchBlob`) rồi lưu thành file
 * `${receiptNo ?? transferCode}.pdf`. Đơn không hoàn tất / đã hủy giao dịch: 409
 * `ORDER_NOT_COMPLETED` (body JSON được đọc lại từ Blob).
 */
export async function downloadReceiptPdf(order: ReceiptPdfOrder): Promise<void> {
  const blob = await fetchBlob(`/orders/${order.id}/receipt.pdf`);
  saveBlob(blob, `${order.receiptNo ?? order.transferCode}.pdf`);
}

/** Tải phiếu thu PDF (chỉ đọc: không tải lại query nào); `isPending` cho nút đang tải. */
export function useDownloadReceiptPdf() {
  return useMutation({ mutationFn: downloadReceiptPdf });
}

/** `POST /orders/:id/cancel` (Story 2.7): hủy đơn chờ. Đơn không còn chờ: 409 `ORDER_NOT_PENDING`. */
export async function cancelOrder(id: string): Promise<OrderItem> {
  const { data } = await http.post<OrderItem>(`/orders/${id}/cancel`);
  return data;
}

export interface VoidOrderInput {
  id: string;
  input: OrderVoidInput;
}

/**
 * `POST /orders/:id/void` (ADMIN, Story 2.11): hủy giao dịch đơn hoàn tất mới nhất của khách, kèm lý
 * do (body qua `orderVoidSchema`, lý do được trim). Không phải đơn hoàn tất mới nhất: 409
 * `VOID_NOT_LATEST`.
 */
export async function voidOrder({ id, input }: VoidOrderInput): Promise<OrderItem> {
  const { data } = await http.post<OrderItem>(`/orders/${id}/void`, orderVoidSchema.parse(input));
  return data;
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

export function useCancelOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: cancelOrder,
    onSuccess: () => {
      void invalidate();
    },
  });
}

export function useVoidOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: voidOrder,
    onSuccess: () => {
      void invalidate();
    },
  });
}
