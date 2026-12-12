import {
  staffCreateSchema,
  staffListQuerySchema,
  staffUpdateSchema,
  type Paginated,
  type StaffCreateInput,
  type StaffItem,
  type StaffListQuery,
  type StaffTempPassword,
  type StaffUpdateInput,
} from '@license-system/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

/** Khóa gốc của mọi query nhân viên (danh sách, số khách phụ trách). */
export const STAFF_KEY = 'staff';

/** `GET /staff` (ADMIN). Query đi qua schema dùng chung với API trước khi gửi. */
export async function fetchStaffList(query: StaffListQuery): Promise<Paginated<StaffItem>> {
  const { data } = await http.get<Paginated<StaffItem>>('/staff', {
    params: staffListQuerySchema.parse(query),
  });
  return data;
}

/** `POST /staff`. Body đi qua `staffCreateSchema` (trim, username chữ thường, `''` thành null). */
export async function createStaff(input: StaffCreateInput): Promise<StaffItem> {
  const { data } = await http.post<StaffItem>('/staff', staffCreateSchema.parse(input));
  return data;
}

/** `PATCH /staff/:id`: chỉ gửi các trường cần đổi. */
export async function updateStaff(id: string, input: StaffUpdateInput): Promise<StaffItem> {
  const { data } = await http.patch<StaffItem>(`/staff/${id}`, staffUpdateSchema.parse(input));
  return data;
}

/** `DELETE /staff/:id` (xóa mềm). */
export async function deleteStaff(id: string): Promise<void> {
  await http.delete(`/staff/${id}`);
}

/** `POST /staff/:id/reset-password`: mật khẩu tạm, chỉ trả một lần. */
export async function resetStaffPassword(id: string): Promise<StaffTempPassword> {
  const { data } = await http.post<StaffTempPassword>(`/staff/${id}/reset-password`);
  return data;
}

/** Một trang nhân viên. Đổi trang thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useStaffList(query: StaffListQuery) {
  return useQuery({
    queryKey: [STAFF_KEY, 'list', query],
    queryFn: () => fetchStaffList(query),
    placeholderData: keepPreviousData,
  });
}

/** Sau mỗi thao tác ghi, tải lại bảng nhân viên. */
function useInvalidateStaff() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [STAFF_KEY] });
}

export function useCreateStaff() {
  const invalidate = useInvalidateStaff();
  return useMutation({ mutationFn: createStaff, onSuccess: invalidate });
}

export function useUpdateStaff() {
  const invalidate = useInvalidateStaff();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: StaffUpdateInput }) => updateStaff(id, input),
    onSuccess: invalidate,
  });
}

export function useDeleteStaff() {
  const invalidate = useInvalidateStaff();
  return useMutation({ mutationFn: deleteStaff, onSuccess: invalidate });
}

/**
 * Reset mật khẩu. Mật khẩu tạm chỉ nằm trong kết quả của mutation (không vào cache query): trang gọi
 * `reset()` khi đóng modal để xóa nó.
 */
export function useResetStaffPassword() {
  const invalidate = useInvalidateStaff();
  // gcTime 0: sau `reset()`, mutation (giữ mật khẩu tạm) rời bộ nhớ ngay thay vì sau 5 phút.
  return useMutation({ mutationFn: resetStaffPassword, onSuccess: invalidate, gcTime: 0 });
}
