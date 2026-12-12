import {
  appSettingsSchema,
  appVersionCreateSchema,
  appVersionUpdateSchema,
  type AppSettings,
  type AppSettingsInput,
  type AppVersionCreateInput,
  type AppVersionItem,
  type AppVersionUpdateInput,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';

const APP_VERSIONS_KEY = 'app-versions';
const LIST_KEY = [APP_VERSIONS_KEY, 'list'] as const;
/** Cùng tiền tố `settings` với các nhóm cấu hình khác (`api/settings.ts`). */
const APP_SETTINGS_KEY = ['settings', 'app'] as const;

/** `GET /app-versions` (ADMIN): mọi phiên bản, mới nhất theo semver trước. */
export async function fetchAppVersions(): Promise<AppVersionItem[]> {
  const { data } = await http.get<AppVersionItem[]>('/app-versions');
  return data;
}

/** `POST /app-versions` (ADMIN). Body đi qua `appVersionCreateSchema` (trim, ghi chú rỗng là null). */
export async function createAppVersion(input: AppVersionCreateInput): Promise<AppVersionItem> {
  const { data } = await http.post<AppVersionItem>(
    '/app-versions',
    appVersionCreateSchema.parse(input),
  );
  return data;
}

/** `PATCH /app-versions/:id` (ADMIN): chỉ gửi các trường cần đổi (không có số phiên bản). */
export async function updateAppVersion(
  id: string,
  input: AppVersionUpdateInput,
): Promise<AppVersionItem> {
  const { data } = await http.patch<AppVersionItem>(
    `/app-versions/${id}`,
    appVersionUpdateSchema.parse(input),
  );
  return data;
}

/** `DELETE /app-versions/:id` (ADMIN, xóa hẳn; đang được chọn thì 409 `APP_VERSION_IN_USE`). */
export async function deleteAppVersion(id: string): Promise<void> {
  await http.delete(`/app-versions/${id}`);
}

/** `GET /settings/app` (ADMIN): bản mới nhất, bản tối thiểu (null = chưa chọn). */
export async function fetchAppSettings(): Promise<AppSettings> {
  const { data } = await http.get<AppSettings>('/settings/app');
  return data;
}

/** `PUT /settings/app` (ADMIN): thay cả nhóm. Body đi qua `appSettingsSchema` (trim, bỏ khóa thừa). */
export async function updateAppSettings(input: AppSettingsInput): Promise<AppSettings> {
  const { data } = await http.put<AppSettings>('/settings/app', appSettingsSchema.parse(input));
  return data;
}

/** Danh sách phiên bản (trang Phiên bản app). */
export function useAppVersions() {
  return useQuery({ queryKey: LIST_KEY, queryFn: fetchAppVersions });
}

/** Cấu hình phiên bản đang chọn (trang Phiên bản app). */
export function useAppSettings() {
  return useQuery({ queryKey: APP_SETTINGS_KEY, queryFn: fetchAppSettings });
}

/** Sau mỗi thao tác ghi (kể cả khi lỗi, ví dụ 404 vì phiên bản vừa bị xóa nơi khác), tải lại danh sách. */
function useInvalidateAppVersions() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [APP_VERSIONS_KEY] });
}

export function useCreateAppVersion() {
  const invalidate = useInvalidateAppVersions();
  return useMutation({ mutationFn: createAppVersion, onSettled: invalidate });
}

export function useUpdateAppVersion() {
  const invalidate = useInvalidateAppVersions();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AppVersionUpdateInput }) =>
      updateAppVersion(id, input),
    onSettled: invalidate,
  });
}

export function useDeleteAppVersion() {
  const invalidate = useInvalidateAppVersions();
  return useMutation({ mutationFn: deleteAppVersion, onSettled: invalidate });
}

/**
 * Lưu cấu hình phiên bản: thành công thì cache lấy phản hồi của server; lỗi (ví dụ 400 vì bản vừa
 * bị xóa nơi khác) thì tải lại danh sách để hai ô chọn và bảng bỏ bản không còn.
 */
export function useUpdateAppSettings() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAppVersions();
  return useMutation({
    mutationFn: updateAppSettings,
    onSuccess: (data) => queryClient.setQueryData(APP_SETTINGS_KEY, data),
    onError: invalidate,
  });
}
