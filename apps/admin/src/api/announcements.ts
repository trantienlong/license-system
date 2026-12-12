import {
  announcementCreateSchema,
  announcementUpdateSchema,
  type AnnouncementCreateInput,
  type AnnouncementItem,
  type AnnouncementUpdateInput,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

const ANNOUNCEMENTS_KEY = 'announcements';
const LIST_KEY = [ANNOUNCEMENTS_KEY, 'list'] as const;

/** `GET /announcements`: thông báo chưa xóa trong phạm vi (STAFF chỉ của mình), mới tạo trước. */
export async function fetchAnnouncements(): Promise<AnnouncementItem[]> {
  const { data } = await http.get<AnnouncementItem[]>('/announcements');
  return data;
}

/** `POST /announcements`. Body đi qua `announcementCreateSchema` (trim, mặc định, bỏ khóa thừa). */
export async function createAnnouncement(
  input: AnnouncementCreateInput,
): Promise<AnnouncementItem> {
  const { data } = await http.post<AnnouncementItem>(
    '/announcements',
    announcementCreateSchema.parse(input),
  );
  return data;
}

/** `PATCH /announcements/:id`: chỉ gửi các trường cần đổi. */
export async function updateAnnouncement(
  id: string,
  input: AnnouncementUpdateInput,
): Promise<AnnouncementItem> {
  const { data } = await http.patch<AnnouncementItem>(
    `/announcements/${id}`,
    announcementUpdateSchema.parse(input),
  );
  return data;
}

/** `DELETE /announcements/:id` (xóa mềm). */
export async function deleteAnnouncement(id: string): Promise<void> {
  await http.delete(`/announcements/${id}`);
}

/** Danh sách thông báo (trang Thông báo app). */
export function useAnnouncements() {
  return useQuery({ queryKey: LIST_KEY, queryFn: fetchAnnouncements });
}

/**
 * Sau mỗi thao tác ghi (kể cả khi lỗi, ví dụ 404 vì thông báo vừa bị xóa nơi khác), tải lại danh
 * sách để bảng không giữ dòng cũ.
 */
function useInvalidateAnnouncements() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [ANNOUNCEMENTS_KEY] });
}

export function useCreateAnnouncement() {
  const invalidate = useInvalidateAnnouncements();
  return useMutation({ mutationFn: createAnnouncement, onSettled: invalidate });
}

export function useUpdateAnnouncement() {
  const invalidate = useInvalidateAnnouncements();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AnnouncementUpdateInput }) =>
      updateAnnouncement(id, input),
    onSettled: invalidate,
  });
}

export function useDeleteAnnouncement() {
  const invalidate = useInvalidateAnnouncements();
  return useMutation({ mutationFn: deleteAnnouncement, onSettled: invalidate });
}
