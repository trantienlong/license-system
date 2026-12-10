import {
  orderQuoteSchema,
  type OrderQuoteInput,
  type OrderQuoteResult,
} from '@license-system/shared';
import { useQuery } from '@tanstack/react-query';
import { http } from './http';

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
