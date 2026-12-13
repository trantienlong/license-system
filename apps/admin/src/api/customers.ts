import {
  CUSTOMER_SEARCH_MAX_LENGTH,
  CustomerActivation,
  customerAuditQuerySchema,
  customerCreateSchema,
  customerListQuerySchema,
  customerLockSchema,
  customerSetExpirySchema,
  customerTransferOwnerSchema,
  customerUpdateSchema,
  type AuditLogItem,
  type CustomerAuditQueryInput,
  type CustomerCreateInput,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  type CustomerListQueryInput,
  type CustomerLockInput,
  type CustomerSetExpiryInput,
  type CustomerTempPassword,
  type CustomerTransferOwnerInput,
  type CustomerTransferOwnerResult,
  type CustomerTrialDays,
  type CustomerUpdateInput,
  type Paginated,
} from '@license-system/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toFormData } from './form-data';
import { http } from './http';
import { STAFF_KEY } from './staff';

/** Tiền tố khóa của mọi query khách (danh sách, chi tiết, nhật ký, thiết bị, phiên). */
export const CUSTOMERS_KEY = 'customers';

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
 * `POST /customers`: tạo khách chưa kích hoạt; `activation: PENDING` kèm `order` thì tạo cùng đơn
 * chờ thanh toán, `ACTIVATE_NOW` kèm `order` + `payment` (Story 2.9) thì tạo, xác nhận đã thu và
 * kích hoạt luôn; đơn trả trong `order`. `TRIAL` (Story 2.10, không `order`) tạo khách dùng thử. Body đi qua `customerCreateSchema` (trim, username chữ
 * thường, `''` thành null, mã giảm giá chữ hoa). `ACTIVATE_NOW` gửi multipart (ảnh biên lai ở
 * `receiptImage`), còn lại JSON.
 */
export async function createCustomer(
  input: CustomerCreateInput,
  receiptImage?: File,
): Promise<CustomerCreateResult> {
  const body = customerCreateSchema.parse(input);
  const { data } = await http.post<CustomerCreateResult>(
    '/customers',
    body.activation === CustomerActivation.ACTIVATE_NOW ? toFormData(body, receiptImage) : body,
  );
  return data;
}

export interface CreateCustomerVariables {
  input: CustomerCreateInput;
  /** Ảnh biên lai, chỉ gửi khi "Kích hoạt ngay". */
  receiptImage?: File;
}

/**
 * `GET /customers/trial-days`: số ngày dùng thử đang cấu hình, cho nhãn "Dùng thử N ngày" của Drawer
 * Tạo khách (Story 2.10). Mọi người đã đăng nhập đọc được.
 */
export async function fetchTrialDays(): Promise<CustomerTrialDays> {
  const { data } = await http.get<CustomerTrialDays>('/customers/trial-days');
  return data;
}

/** `GET /customers/:id`: chi tiết một khách trong phạm vi (ngoài phạm vi hoặc đã xóa: 404). */
export async function fetchCustomer(id: string): Promise<CustomerDetail> {
  const { data } = await http.get<CustomerDetail>(`/customers/${id}`);
  return data;
}

/**
 * `PATCH /customers/:id`: chỉ gửi các trường cần đổi. Body đi qua `customerUpdateSchema` (trim,
 * username chữ thường, `''` thành null; khóa khác bị từ chối trước khi gửi).
 */
export async function updateCustomer(
  id: string,
  input: CustomerUpdateInput,
): Promise<CustomerDetail> {
  const { data } = await http.patch<CustomerDetail>(
    `/customers/${id}`,
    customerUpdateSchema.parse(input),
  );
  return data;
}

/** `POST /customers/:id/lock`: khóa với lý do (khóa lại thì đổi lý do). */
export async function lockCustomer(id: string, input: CustomerLockInput): Promise<CustomerDetail> {
  const { data } = await http.post<CustomerDetail>(
    `/customers/${id}/lock`,
    customerLockSchema.parse(input),
  );
  return data;
}

/** `POST /customers/:id/unlock`. */
export async function unlockCustomer(id: string): Promise<CustomerDetail> {
  const { data } = await http.post<CustomerDetail>(`/customers/${id}/unlock`);
  return data;
}

/** `POST /customers/:id/reset-password`: mật khẩu tạm, chỉ trả một lần. */
export async function resetCustomerPassword(id: string): Promise<CustomerTempPassword> {
  const { data } = await http.post<CustomerTempPassword>(`/customers/${id}/reset-password`);
  return data;
}

/**
 * `POST /customers/:id/set-expiry` (ADMIN, Story 2.11): hạn mới là 23:59:59 giờ VN của `expiryDate`
 * (`YYYY-MM-DD`), kèm lý do. Body đi qua `customerSetExpirySchema` (lý do được trim).
 */
export async function setCustomerExpiry(
  id: string,
  input: CustomerSetExpiryInput,
): Promise<CustomerDetail> {
  const { data } = await http.post<CustomerDetail>(
    `/customers/${id}/set-expiry`,
    customerSetExpirySchema.parse(input),
  );
  return data;
}

/**
 * `POST /customers/transfer-owner` (ADMIN, Story 2.11): chuyển người phụ trách của các khách sang một
 * nhân viên. Body đi qua `customerTransferOwnerSchema` (id chữ thường).
 */
export async function transferCustomerOwner(
  input: CustomerTransferOwnerInput,
): Promise<CustomerTransferOwnerResult> {
  const { data } = await http.post<CustomerTransferOwnerResult>(
    '/customers/transfer-owner',
    customerTransferOwnerSchema.parse(input),
  );
  return data;
}

/** `DELETE /customers/:id` (xóa mềm). */
export async function deleteCustomer(id: string): Promise<void> {
  await http.delete(`/customers/${id}`);
}

/** `GET /customers/:id/audit`: nhật ký của một khách, mới nhất trước. */
export async function fetchCustomerAudit(
  id: string,
  query: CustomerAuditQueryInput,
): Promise<Paginated<AuditLogItem>> {
  const { data } = await http.get<Paginated<AuditLogItem>>(`/customers/${id}/audit`, {
    params: customerAuditQuerySchema.parse(query),
  });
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

/** Số khách tối đa của ô chọn khách (một trang `GET /customers`). */
export const CUSTOMER_OPTIONS_PAGE_SIZE = 20;

/**
 * Khách cho ô chọn khách (`CustomerSelect`, Story 6.6): trang đầu của `GET /customers?q=` (theo
 * phạm vi của người gọi), tối đa `CUSTOMER_OPTIONS_PAGE_SIZE` khách. `q` rỗng là mọi khách; dài hơn
 * giới hạn của ô tìm kiếm thì bị cắt. Đổi từ khóa thì giữ danh sách cũ tới khi có danh sách mới.
 */
export function useCustomerOptions(q: string) {
  const search = q.trim().slice(0, CUSTOMER_SEARCH_MAX_LENGTH);
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'options', search],
    queryFn: () => fetchCustomers({ q: search, pageSize: CUSTOMER_OPTIONS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
}

/** Tạo khách; xong thì tải lại danh sách khách (cả số đếm). */
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, receiptImage }: CreateCustomerVariables) =>
      createCustomer(input, receiptImage),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] }),
  });
}

/** Số ngày dùng thử đang cấu hình (`{ trialDays }`). */
export function useTrialDays() {
  return useQuery({ queryKey: [CUSTOMERS_KEY, 'trial-days'], queryFn: fetchTrialDays });
}

/** Chi tiết một khách. */
export function useCustomer(id: string) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'detail', id],
    queryFn: () => fetchCustomer(id),
  });
}

/** Một trang nhật ký của khách. Đổi trang thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useCustomerAudit(id: string, query: CustomerAuditQueryInput) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'audit', id, query],
    queryFn: () => fetchCustomerAudit(id, query),
    placeholderData: keepPreviousData,
  });
}

/** Sau mỗi thao tác ghi, tải lại mọi query khách (danh sách, số đếm, chi tiết, nhật ký). */
function useInvalidateCustomers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] });
}

export function useUpdateCustomer() {
  const invalidate = useInvalidateCustomers();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CustomerUpdateInput }) =>
      updateCustomer(id, input),
    onSuccess: invalidate,
  });
}

export function useLockCustomer() {
  const invalidate = useInvalidateCustomers();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CustomerLockInput }) =>
      lockCustomer(id, input),
    onSuccess: invalidate,
  });
}

export function useUnlockCustomer() {
  const invalidate = useInvalidateCustomers();
  return useMutation({ mutationFn: unlockCustomer, onSuccess: invalidate });
}

/** Đặt hạn tùy chỉnh (ADMIN); xong thì tải lại mọi query khách (chi tiết hiện hạn mới). */
export function useSetCustomerExpiry() {
  const invalidate = useInvalidateCustomers();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CustomerSetExpiryInput }) =>
      setCustomerExpiry(id, input),
    onSuccess: invalidate,
  });
}

/**
 * Chuyển người phụ trách (ADMIN); xong thì tải lại mọi query khách và nhân viên (số khách phụ trách
 * của từng nhân viên đổi).
 */
export function useTransferCustomerOwner() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: transferCustomerOwner,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] }),
        queryClient.invalidateQueries({ queryKey: [STAFF_KEY] }),
      ]),
  });
}

/**
 * Xóa khách; xong thì tải lại các query khách, trừ chi tiết và nhật ký của chính khách vừa xóa (giờ
 * trả 404): trang chi tiết không nháy "Không tìm thấy" trước khi về danh sách.
 */
export function useDeleteCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCustomer,
    onSuccess: (_data, id) =>
      queryClient.invalidateQueries({
        queryKey: [CUSTOMERS_KEY],
        // Khóa chi tiết `[customers, 'detail', id]`, nhật ký `[customers, 'audit', id, query]`.
        predicate: (query) => query.queryKey[2] !== id,
      }),
  });
}

/**
 * Reset mật khẩu khách. Mật khẩu tạm chỉ nằm trong kết quả của mutation (không vào cache query):
 * nơi gọi `reset()` khi đóng modal để xóa nó.
 */
export function useResetCustomerPassword() {
  const invalidate = useInvalidateCustomers();
  // gcTime 0: sau `reset()`, mutation (giữ mật khẩu tạm) rời bộ nhớ ngay thay vì sau 5 phút.
  return useMutation({ mutationFn: resetCustomerPassword, onSuccess: invalidate, gcTime: 0 });
}
