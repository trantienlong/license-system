import {
  customerCreateSchema,
  customerListQuerySchema,
  type CustomerCreateInput,
  type CustomerList,
  type CustomerListItem,
  type CustomerListQueryInput,
} from '@license-system/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

const CUSTOMERS_KEY = 'customers';

/**
 * `GET /customers`: trang khách trong phạm vi kèm số đếm thẻ lọc nhanh. Query đi qua schema dùng
 * chung với API trước khi gửi (`q` rỗng bị bỏ, id chữ thường).
 */
export async function fetchCustomers(query: CustomerListQueryInput): Promise<CustomerList> {
  const { data } = await http.get<CustomerList>('/customers', {
    params: customerListQuerySchema.parse(query),
  });
  return data;
}

/**
 * `POST /customers`: tạo khách chưa kích hoạt. Body đi qua `customerCreateSchema` (trim, username
 * chữ thường, `''` thành null).
 */
export async function createCustomer(input: CustomerCreateInput): Promise<CustomerListItem> {
  const { data } = await http.post<CustomerListItem>(
    '/customers',
    customerCreateSchema.parse(input),
  );
  return data;
}

/** Một trang khách. Đổi trang hoặc bộ lọc thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useCustomers(query: CustomerListQueryInput) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'list', query],
    queryFn: () => fetchCustomers(query),
    placeholderData: keepPreviousData,
  });
}

/** Tạo khách; xong thì tải lại danh sách khách (cả số đếm). */
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCustomer,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] }),
  });
}
