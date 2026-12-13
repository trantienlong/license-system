import type {
  ExpiringList,
  ExpiringQueryInput,
  ExpiryCalendar,
  ExpiryCalendarQueryInput,
} from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CUSTOMERS_KEY } from './customers';
import { http } from './http';

/*
 * Lịch hết hạn (Story 6.4). Khóa query nằm dưới `CUSTOMERS_KEY`: mọi thao tác ghi khách hoặc đơn
 * (gia hạn, xác nhận đã thu, hủy giao dịch, đặt hạn, khóa, xóa) đã tải lại `[CUSTOMERS_KEY]`, nên
 * lịch và các tab cũng được tải lại theo.
 */

/**
 * `GET /stats/expiry-calendar`: số khách hết hạn theo từng ngày VN của `month` (`YYYY-MM`). Gửi
 * nguyên query (giá trị `undefined` bị bỏ); STAFF luôn chỉ nhận khách của mình.
 */
export async function fetchExpiryCalendar(
  query: ExpiryCalendarQueryInput,
): Promise<ExpiryCalendar> {
  const { data } = await http.get<ExpiryCalendar>('/stats/expiry-calendar', { params: query });
  return data;
}

/** Lịch của tháng đang xem. Đổi tháng hoặc nhân viên thì giữ số cũ tới khi có số mới. */
export function useExpiryCalendar(query: ExpiryCalendarQueryInput) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'expiry-calendar', query],
    queryFn: () => fetchExpiryCalendar(query),
    placeholderData: keepPreviousData,
  });
}

/**
 * `GET /stats/expiring`: một trang khách của tab `range` (dòng như danh sách khách). Gửi nguyên query
 * (giá trị `undefined` bị bỏ); STAFF luôn chỉ nhận khách của mình.
 */
export async function fetchExpiring(query: ExpiringQueryInput): Promise<ExpiringList> {
  const { data } = await http.get<ExpiringList>('/stats/expiring', { params: query });
  return data;
}

/** Một trang của tab đang mở. Đổi trang thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useExpiring(query: ExpiringQueryInput) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'expiring', query],
    queryFn: () => fetchExpiring(query),
    placeholderData: keepPreviousData,
  });
}
