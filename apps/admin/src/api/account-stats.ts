import type { AccountStatsItem, AccountStatsQueryInput, Paginated } from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from './http';

const STATS_KEY = 'stats';

/**
 * `GET /stats/accounts` (Story 6.7): một trang khách trong phạm vi, mỗi khách một dòng (tổng đã trả,
 * số lần gia hạn, kích hoạt đầu, hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online), sắp
 * theo `sort` ở server. Giá trị `undefined` bị bỏ. STAFF luôn nhận khách của chính mình.
 */
export async function fetchAccountStats(
  query: AccountStatsQueryInput,
): Promise<Paginated<AccountStatsItem>> {
  const { data } = await http.get<Paginated<AccountStatsItem>>('/stats/accounts', {
    params: query,
  });
  return data;
}

/** Bảng Tài khoản của trang, cách sắp xếp, nhân viên đang chọn. Đổi thì giữ bảng cũ tới khi có mới. */
export function useAccountStats(query: AccountStatsQueryInput) {
  return useQuery({
    queryKey: [STATS_KEY, 'accounts', query],
    queryFn: () => fetchAccountStats(query),
    placeholderData: keepPreviousData,
  });
}
