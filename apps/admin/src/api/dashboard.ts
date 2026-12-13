import type { DashboardQueryInput, DashboardStats } from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CUSTOMERS_KEY } from './customers';
import { http } from './http';

/*
 * Dashboard (Story 6.2). Khóa query nằm dưới `CUSTOMERS_KEY`: gia hạn, tạo đơn, xác nhận đã thu (và
 * mọi thao tác ghi khách khác) đã tải lại `[CUSTOMERS_KEY]`, nên hai bảng "Sắp hết hạn" và "Đơn chờ
 * thanh toán" tải lại theo. Thẻ số và biểu đồ được server cache 60 giây.
 */

/**
 * `GET /stats/dashboard`: thẻ số, biểu đồ và hai danh sách nhanh. Gửi nguyên query (giá trị
 * `undefined` bị bỏ); STAFF luôn chỉ nhận số của mình (`staffId` bị bỏ qua).
 */
export async function fetchDashboard(query: DashboardQueryInput): Promise<DashboardStats> {
  const { data } = await http.get<DashboardStats>('/stats/dashboard', { params: query });
  return data;
}

/** Dashboard của bộ lọc đang chọn. Đổi nhân viên thì giữ số cũ tới khi có số mới. */
export function useDashboard(query: DashboardQueryInput) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'dashboard', query],
    queryFn: () => fetchDashboard(query),
    placeholderData: keepPreviousData,
  });
}
