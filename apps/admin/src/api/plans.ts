import {
  planCreateSchema,
  planReorderSchema,
  planUpdateSchema,
  type PlanCreateInput,
  type PlanItem,
  type PlanUpdateInput,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

const PLANS_KEY = 'plans';
const LIST_KEY = [PLANS_KEY, 'list'] as const;

/** `GET /plans`: gói chưa xóa theo thứ tự hiển thị (STAFF chỉ nhận gói đang bán). */
export async function fetchPlans(): Promise<PlanItem[]> {
  const { data } = await http.get<PlanItem[]>('/plans');
  return data;
}

/** `POST /plans` (ADMIN). Body đi qua `planCreateSchema` (trim, `''` thành null, mặc định). */
export async function createPlan(input: PlanCreateInput): Promise<PlanItem> {
  const { data } = await http.post<PlanItem>('/plans', planCreateSchema.parse(input));
  return data;
}

/** `PATCH /plans/:id` (ADMIN): chỉ gửi các trường cần đổi. */
export async function updatePlan(id: string, input: PlanUpdateInput): Promise<PlanItem> {
  const { data } = await http.patch<PlanItem>(`/plans/${id}`, planUpdateSchema.parse(input));
  return data;
}

/** `DELETE /plans/:id` (ADMIN, xóa mềm). */
export async function deletePlan(id: string): Promise<void> {
  await http.delete(`/plans/${id}`);
}

/** `POST /plans/reorder` (ADMIN): id mọi gói theo thứ tự mới. Trả danh sách theo thứ tự đó. */
export async function reorderPlans(ids: readonly string[]): Promise<PlanItem[]> {
  const { data } = await http.post<PlanItem[]>('/plans/reorder', planReorderSchema.parse({ ids }));
  return data;
}

/** Danh sách gói (bảng Gói & giá; ô chọn gói của các trang khác). */
export function usePlans() {
  return useQuery({ queryKey: LIST_KEY, queryFn: fetchPlans });
}

/** Sau mỗi thao tác ghi, tải lại danh sách gói. */
function useInvalidatePlans() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [PLANS_KEY] });
}

export function useCreatePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({ mutationFn: createPlan, onSuccess: invalidate });
}

export function useUpdatePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PlanUpdateInput }) => updatePlan(id, input),
    // Cả khi lỗi (ví dụ 404 vì gói vừa bị xóa ở nơi khác): tải lại để bảng không giữ dòng cũ.
    onSettled: invalidate,
  });
}

export function useDeletePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({ mutationFn: deletePlan, onSettled: invalidate });
}

/** `items` theo thứ tự của `ids` (gói không có trong `ids` giữ ở cuối, theo thứ tự cũ). */
function orderBy(items: readonly PlanItem[], ids: readonly string[]): PlanItem[] {
  const position = new Map(ids.map((id, index) => [id, index]));
  const rank = (item: PlanItem) => position.get(item.id) ?? ids.length;
  return [...items].sort((a, b) => rank(a) - rank(b));
}

/**
 * Sắp xếp gói. Bảng đổi thứ tự ngay (cập nhật lạc quan cache danh sách), lỗi thì trả về thứ tự cũ;
 * xong thì tải lại danh sách từ server.
 */
export function useReorderPlans() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reorderPlans,
    onMutate: async (ids: readonly string[]) => {
      await queryClient.cancelQueries({ queryKey: LIST_KEY });
      const previous = queryClient.getQueryData<PlanItem[]>(LIST_KEY);
      if (previous) {
        queryClient.setQueryData<PlanItem[]>(LIST_KEY, orderBy(previous, ids));
      }
      return { previous };
    },
    onError: (_err, _ids, context) => {
      if (context?.previous) {
        queryClient.setQueryData<PlanItem[]>(LIST_KEY, context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [PLANS_KEY] }),
  });
}
