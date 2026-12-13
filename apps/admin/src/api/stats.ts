import type {
  CommissionQueryInput,
  CommissionStats,
  CustomerUsage,
  CustomerUsageDays,
  RevenueQueryInput,
  RevenueStats,
  UsageQueryInput,
  UsageStats,
} from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from './http';

const STATS_KEY = 'stats';

/**
 * `GET /stats/revenue` (Story 6.3): doanh thu và số lượng bán theo kỳ, theo gói và tổng. Gửi nguyên
 * bộ lọc (giá trị `undefined` bị bỏ); server kiểm tham số (khoảng ngày, số kỳ tối đa) và trả lỗi
 * `VALIDATION_ERROR` có thông điệp theo trường. STAFF luôn nhận số của chính mình.
 */
export async function fetchRevenue(query: RevenueQueryInput): Promise<RevenueStats> {
  const { data } = await http.get<RevenueStats>('/stats/revenue', { params: query });
  return data;
}

/** Doanh thu của bộ lọc đang chọn (trang Doanh thu). Đổi bộ lọc thì giữ số cũ tới khi có số mới. */
export function useRevenue(query: RevenueQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'revenue', query],
    queryFn: () => fetchRevenue(query),
    placeholderData: keepPreviousData,
  });
}

/**
 * `GET /stats/commission` (Story 6.8): số đơn, thực thu, tỉ lệ đã chốt và hoa hồng theo người được
 * tính doanh số, và dòng tổng. Gửi nguyên bộ lọc (giá trị `undefined` bị bỏ); STAFF luôn nhận dòng
 * của chính mình.
 */
export async function fetchCommission(query: CommissionQueryInput): Promise<CommissionStats> {
  const { data } = await http.get<CommissionStats>('/stats/commission', { params: query });
  return data;
}

/** Hoa hồng của bộ lọc đang chọn (trang Hoa hồng). Đổi bộ lọc thì giữ số cũ tới khi có số mới. */
export function useCommission(query: CommissionQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'commission', query],
    queryFn: () => fetchCommission(query),
    placeholderData: keepPreviousData,
  });
}

/**
 * `GET /stats/usage` (Story 6.5): DAU, phút theo ngày và tháng, trung bình mỗi phiên, top khách,
 * phân bố phiên bản và hệ điều hành. Gửi nguyên bộ lọc như `fetchRevenue`; STAFF luôn nhận số của
 * khách mình phụ trách.
 */
export async function fetchUsage(query: UsageQueryInput): Promise<UsageStats> {
  const { data } = await http.get<UsageStats>('/stats/usage', { params: query });
  return data;
}

/** Số liệu sử dụng của bộ lọc đang chọn (trang Sử dụng). Đổi bộ lọc thì giữ số cũ tới khi có số mới. */
export function useUsage(query: UsageQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'usage', query],
    queryFn: () => fetchUsage(query),
    placeholderData: keepPreviousData,
  });
}

/** `GET /customers/:id/usage` (Story 6.5): phút và phiên mỗi ngày của 30 hoặc 90 ngày gần nhất. */
export async function fetchCustomerUsage(
  customerId: string,
  days: CustomerUsageDays,
): Promise<CustomerUsage> {
  const { data } = await http.get<CustomerUsage>(`/customers/${customerId}/usage`, {
    params: { days },
  });
  return data;
}

/**
 * Sử dụng của một khách (tab Sử dụng). Không giữ số cũ khi đổi số ngày: số 30 ngày không bị hiện
 * dưới nút "90 ngày" trong lúc chờ.
 */
export function useCustomerUsage(customerId: string, days: CustomerUsageDays) {
  return useQuery({
    queryKey: [STATS_KEY, 'customer-usage', customerId, days],
    queryFn: () => fetchCustomerUsage(customerId, days),
  });
}
