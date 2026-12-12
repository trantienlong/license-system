import type { RevenueQueryInput, RevenueStats } from '@license-system/shared';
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
