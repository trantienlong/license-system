import type {
  CustomerLoginsQueryInput,
  LoginEventItem,
  LoginStats,
  LoginStatsQueryInput,
  Paginated,
} from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from './http';

const STATS_KEY = 'stats';

/**
 * `GET /stats/logins` (Story 6.6): chuỗi thành công / thất bại theo ngày và một trang lượt đăng nhập
 * phần mềm. Gửi nguyên bộ lọc (giá trị `undefined` bị bỏ); server kiểm tham số và trả lỗi
 * `VALIDATION_ERROR` có thông điệp theo trường. STAFF luôn nhận lượt của khách mình phụ trách.
 */
export async function fetchLoginStats(query: LoginStatsQueryInput): Promise<LoginStats> {
  const { data } = await http.get<LoginStats>('/stats/logins', { params: query });
  return data;
}

/** Lượt đăng nhập của bộ lọc đang chọn (trang Đăng nhập). Đổi bộ lọc thì giữ số cũ tới khi có số mới. */
export function useLoginStats(query: LoginStatsQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'logins', query],
    queryFn: () => fetchLoginStats(query),
    placeholderData: keepPreviousData,
  });
}

/** `GET /customers/:id/logins` (Story 6.6): một trang lượt đăng nhập của khách, mới nhất trước. */
export async function fetchCustomerLogins(
  customerId: string,
  query: CustomerLoginsQueryInput,
): Promise<Paginated<LoginEventItem>> {
  const { data } = await http.get<Paginated<LoginEventItem>>(`/customers/${customerId}/logins`, {
    params: query,
  });
  return data;
}

/**
 * Lịch sử đăng nhập của một khách (tab Lịch sử đăng nhập). Đổi trang hoặc kết quả thì bảng giữ dữ
 * liệu cũ tới khi có dữ liệu mới.
 */
export function useCustomerLogins(customerId: string, query: CustomerLoginsQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'customer-logins', customerId, query],
    queryFn: () => fetchCustomerLogins(customerId, query),
    placeholderData: keepPreviousData,
  });
}
