import {
  discountCodeCreateSchema,
  discountCodeUpdateSchema,
  type DiscountCodeCreateInput,
  type DiscountCodeItem,
  type DiscountCodeUpdateInput,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

const DISCOUNT_CODES_KEY = 'discount-codes';
const LIST_KEY = [DISCOUNT_CODES_KEY, 'list'] as const;

/** `GET /discount-codes` (ADMIN): mã chưa xóa, mới tạo trước. */
export async function fetchDiscountCodes(): Promise<DiscountCodeItem[]> {
  const { data } = await http.get<DiscountCodeItem[]>('/discount-codes');
  return data;
}

/**
 * `POST /discount-codes` (ADMIN). Body đi qua `discountCodeCreateSchema` (mã trim, chữ hoa; ngày,
 * lượt tối đa, gói, bật mặc định).
 */
export async function createDiscountCode(
  input: DiscountCodeCreateInput,
): Promise<DiscountCodeItem> {
  const { data } = await http.post<DiscountCodeItem>(
    '/discount-codes',
    discountCodeCreateSchema.parse(input),
  );
  return data;
}

/** `PATCH /discount-codes/:id` (ADMIN): chỉ gửi các trường cần đổi. */
export async function updateDiscountCode(
  id: string,
  input: DiscountCodeUpdateInput,
): Promise<DiscountCodeItem> {
  const { data } = await http.patch<DiscountCodeItem>(
    `/discount-codes/${id}`,
    discountCodeUpdateSchema.parse(input),
  );
  return data;
}

/** `DELETE /discount-codes/:id` (ADMIN, xóa mềm). */
export async function deleteDiscountCode(id: string): Promise<void> {
  await http.delete(`/discount-codes/${id}`);
}

/** Danh sách mã giảm giá (trang Mã giảm giá). */
export function useDiscountCodes() {
  return useQuery({ queryKey: LIST_KEY, queryFn: fetchDiscountCodes });
}

/** Sau mỗi thao tác ghi (kể cả khi lỗi, ví dụ 404 vì mã vừa bị xóa nơi khác), tải lại danh sách. */
function useInvalidateDiscountCodes() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [DISCOUNT_CODES_KEY] });
}

export function useCreateDiscountCode() {
  const invalidate = useInvalidateDiscountCodes();
  return useMutation({ mutationFn: createDiscountCode, onSettled: invalidate });
}

export function useUpdateDiscountCode() {
  const invalidate = useInvalidateDiscountCodes();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: DiscountCodeUpdateInput }) =>
      updateDiscountCode(id, input),
    onSettled: invalidate,
  });
}

export function useDeleteDiscountCode() {
  const invalidate = useInvalidateDiscountCodes();
  return useMutation({ mutationFn: deleteDiscountCode, onSettled: invalidate });
}
