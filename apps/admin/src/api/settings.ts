import {
  EDITABLE_SETTINGS_SCHEMAS,
  type Bank,
  type CompanySettings,
  type EditableSettingGroup,
  type EditableSettings,
  type EditableSettingsInput,
  type LicensePublicKey,
  type PublicSettings,
  type SmtpTestInput,
  type VietQrPreviewQueryInput,
  smtpTestSchema,
  vietQrPreviewQuerySchema,
} from '@license-system/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { http } from './http';
import { fetchImageDataUrl } from './image';

const SETTINGS_KEY = 'settings';
const PUBLIC_SETTINGS_KEY = [SETTINGS_KEY, 'public'] as const;
const LICENSE_PUBLIC_KEY_KEY = [SETTINGS_KEY, 'public-key'] as const;
const BANKS_KEY = ['banks'] as const;
const COMPANY_LOGO_KEY = 'company-logo';
const LOGO_URL = '/settings/company/logo';
const VIETQR_KEY = 'vietqr';
const VIETQR_PREVIEW_URL = '/vietqr/preview.png';

/** Cấu hình công khai đổi rất ít: dùng lại trong 1 phút. Lưu cấu hình thì làm mới ngay. */
const PUBLIC_SETTINGS_STALE_TIME = 60_000;

function settingsKey(group: EditableSettingGroup) {
  return [SETTINGS_KEY, group] as const;
}

/** `GET /settings/{nhóm}` (ADMIN). */
export async function fetchSettings<G extends EditableSettingGroup>(
  group: G,
): Promise<EditableSettings[G]> {
  const { data } = await http.get<EditableSettings[G]>(`/settings/${group}`);
  return data;
}

/**
 * `PUT /settings/{nhóm}`. Body đi qua schema dùng chung với API (trim, bỏ khóa thừa) trước khi gửi.
 * Server trả cả nhóm sau khi lưu.
 */
export async function updateSettings<G extends EditableSettingGroup>(
  group: G,
  input: EditableSettingsInput[G],
): Promise<EditableSettings[G]> {
  const body: unknown = EDITABLE_SETTINGS_SCHEMAS[group].parse(input);
  const { data } = await http.put<EditableSettings[G]>(`/settings/${group}`, body);
  return data;
}

/** `GET /settings/public` (mọi người đã đăng nhập): công ty và `warnDays`. */
export async function fetchPublicSettings(): Promise<PublicSettings> {
  const { data } = await http.get<PublicSettings>('/settings/public');
  return data;
}

/**
 * `GET /settings/public-key` (ADMIN): `kid` và khóa công khai Ed25519 đang ký license (base64 32 byte
 * thô, đúng chuỗi phần mềm nhúng).
 */
export async function fetchLicensePublicKey(): Promise<LicensePublicKey> {
  const { data } = await http.get<LicensePublicKey>('/settings/public-key');
  return data;
}

/** `GET /banks` (ADMIN): danh sách ngân hàng VietQR. */
export async function fetchBanks(): Promise<Bank[]> {
  const { data } = await http.get<Bank[]>('/banks');
  return data;
}

/** `POST /settings/company/logo`: multipart, field `file`. Server trả cấu hình công ty mới. */
export async function uploadCompanyLogo(file: File): Promise<CompanySettings> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await http.post<CompanySettings>(LOGO_URL, form);
  return data;
}

/**
 * `POST /settings/smtp/test` (ADMIN): gửi email thử tới `to` bằng cấu hình SMTP đã lưu. Body đi qua
 * schema dùng chung với API (trim) trước khi gửi.
 */
export async function sendSmtpTest(input: SmtpTestInput): Promise<void> {
  await http.post('/settings/smtp/test', smtpTestSchema.parse(input));
}

/** `GET /settings/company/logo` dạng data URL (cần Bearer nên không dùng thẳng làm `src`). */
export function fetchCompanyLogo(): Promise<string> {
  return fetchImageDataUrl(LOGO_URL);
}

/**
 * `GET /vietqr/preview.png` (ADMIN) dạng data URL: QR mẫu tới ngân hàng và số tài khoản đang nhập
 * (chưa lưu). Query đi qua schema dùng chung với API (khóa lạ bị bỏ).
 */
export function fetchVietQrPreview(input: VietQrPreviewQueryInput): Promise<string> {
  return fetchImageDataUrl(VIETQR_PREVIEW_URL, vietQrPreviewQuerySchema.parse(input));
}

export function useSettings<G extends EditableSettingGroup>(group: G) {
  return useQuery({
    queryKey: settingsKey(group),
    queryFn: () => fetchSettings(group),
  });
}

/** Sau khi lưu: cache của nhóm lấy phản hồi server, cấu hình công khai được tải lại. */
function onSettingsSaved<G extends EditableSettingGroup>(
  queryClient: QueryClient,
  group: G,
  data: EditableSettings[G],
): void {
  queryClient.setQueryData(settingsKey(group), data);
  void queryClient.invalidateQueries({ queryKey: PUBLIC_SETTINGS_KEY });
}

export function useUpdateSettings<G extends EditableSettingGroup>(group: G) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: EditableSettingsInput[G]) => updateSettings(group, input),
    onSuccess: (data) => onSettingsSaved(queryClient, group, data),
  });
}

export function usePublicSettings() {
  return useQuery({
    queryKey: PUBLIC_SETTINGS_KEY,
    queryFn: fetchPublicSettings,
    staleTime: PUBLIC_SETTINGS_STALE_TIME,
  });
}

/**
 * Khóa công khai license. staleTime mặc định: mở lại trang Cấu hình thì tải lại (xoay khóa đổi
 * `LICENSE_ACTIVE_KID` rồi khởi động lại api).
 */
export function useLicensePublicKey() {
  return useQuery({
    queryKey: LICENSE_PUBLIC_KEY_KEY,
    queryFn: fetchLicensePublicKey,
  });
}

/** Danh sách ngân hàng không đổi khi app đang chạy: tải một lần. */
export function useBanks() {
  return useQuery({
    queryKey: BANKS_KEY,
    queryFn: fetchBanks,
    staleTime: Infinity,
  });
}

export function useUploadCompanyLogo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadCompanyLogo,
    onSuccess: (data) => onSettingsSaved(queryClient, 'company', data),
  });
}

/**
 * Ảnh logo công ty (data URL) theo `logoKey`. Mỗi lần tải logo mới thì `logoKey` đổi nên tải lại.
 * Không có logo (`null`) thì không gọi API.
 */
export function useCompanyLogo(logoKey: string | null) {
  return useQuery({
    queryKey: [SETTINGS_KEY, COMPANY_LOGO_KEY, logoKey],
    queryFn: fetchCompanyLogo,
    enabled: logoKey !== null,
    staleTime: Infinity,
  });
}

/**
 * QR mẫu (data URL) của ngân hàng và số tài khoản hợp lệ; `null` (chưa đủ, sai dạng) thì không gọi
 * API. Cùng giá trị cho cùng ảnh nên không tải lại.
 */
export function useVietQrPreview(input: VietQrPreviewQueryInput | null) {
  return useQuery({
    queryKey: [VIETQR_KEY, 'preview', input],
    queryFn: () =>
      input === null
        ? Promise.reject(new Error('Chưa đủ ngân hàng và số tài khoản'))
        : fetchVietQrPreview(input),
    enabled: input !== null,
    staleTime: Infinity,
    retry: false,
  });
}

export function useSendSmtpTest() {
  return useMutation({ mutationFn: sendSmtpTest });
}
