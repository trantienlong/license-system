import {
  DEFAULT_PAGE_SIZE,
  trashListQuerySchema,
  type TrashList,
  type TrashType,
} from '@license-system/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CUSTOMERS_KEY } from './customers';
import { http } from './http';
import { NOTIFICATIONS_KEY, UNREAD_COUNT_KEY } from './notifications';
import { STAFF_KEY } from './staff';

const TRASH_KEY = 'trash';

/**
 * Danh sách có thể đổi khi một bản ghi rời thùng rác (khôi phục hoặc xóa vĩnh viễn): danh sách của
 * từng loại, đơn hàng (đơn chỉ hiện khi khách của đơn chưa xóa; xóa vĩnh viễn khách xóa cả đơn), và
 * thông báo web của chuông (thông báo về khách chỉ hiện khi khách chưa xóa; xóa vĩnh viễn khách xóa
 * cả thông báo về khách).
 */
const RELATED_KEYS: readonly (readonly string[])[] = [
  [CUSTOMERS_KEY],
  [STAFF_KEY],
  ['plans'],
  ['discount-codes'],
  ['announcements'],
  ['orders'],
  NOTIFICATIONS_KEY,
  UNREAD_COUNT_KEY,
];

/** Một bản ghi trong thùng rác: loại và id. */
export interface TrashTarget {
  type: TrashType;
  id: string;
}

/**
 * `GET /trash?type=<loại>`: một trang bản ghi đã xóa mềm của loại đó, xóa sau đứng trước. Query đi
 * qua `trashListQuerySchema` (cùng schema với API). STAFF chỉ dùng được `type=customer`.
 */
export async function fetchTrash<T extends TrashType>(
  type: T,
  page: number,
  pageSize: number = DEFAULT_PAGE_SIZE,
): Promise<TrashList<T>> {
  const { data } = await http.get<TrashList<T>>('/trash', {
    params: trashListQuerySchema.parse({ type, page, pageSize }),
  });
  return data;
}

/** `POST /trash/:type/:id/restore` (204): đưa bản ghi về nguyên trạng. */
export async function restoreTrashItem({ type, id }: TrashTarget): Promise<void> {
  await http.post(`/trash/${type}/${id}/restore`);
}

/** `DELETE /trash/:type/:id` (204, chỉ ADMIN): xóa vĩnh viễn, không hoàn tác được. */
export async function purgeTrashItem({ type, id }: TrashTarget): Promise<void> {
  await http.delete(`/trash/${type}/${id}`);
}

/** Một trang thùng rác của một loại. Đổi trang thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useTrash<T extends TrashType>(type: T, page: number, pageSize: number) {
  return useQuery({
    queryKey: [TRASH_KEY, 'list', type, page, pageSize],
    queryFn: () => fetchTrash(type, page, pageSize),
    placeholderData: keepPreviousData,
  });
}

/**
 * Sau mỗi thao tác (kể cả khi lỗi, ví dụ 404 vì bản ghi vừa được khôi phục nơi khác), tải lại thùng
 * rác để dòng cũ biến mất. Thành công thì tải lại cả các danh sách liên quan.
 */
function useInvalidateTrash() {
  const queryClient = useQueryClient();
  return (succeeded: boolean) => {
    const keys = succeeded ? [[TRASH_KEY], ...RELATED_KEYS] : [[TRASH_KEY]];
    return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}

export function useRestoreTrashItem() {
  const invalidate = useInvalidateTrash();
  return useMutation({
    mutationFn: restoreTrashItem,
    onSettled: (_data, error) => invalidate(error === null),
  });
}

export function usePurgeTrashItem() {
  const invalidate = useInvalidateTrash();
  return useMutation({
    mutationFn: purgeTrashItem,
    onSettled: (_data, error) => invalidate(error === null),
  });
}
