import { z } from 'zod';
import { isCalendarDate } from './audit-logs';
import { APP_VERSION_MESSAGE, appVersionSchema } from './client-license';
import { optionalText, trimmedText } from './fields';

/**
 * Phiên bản app (Story 3.4, FR-71, FR-115). Schema body của `/api/admin/app-versions` và
 * `PUT /api/admin/settings/app`, dùng chung cho trang Phiên bản app. Khóa lạ bị bỏ (kể cả
 * `version` của PATCH: số phiên bản không sửa được, sai thì xóa rồi tạo lại).
 *
 * Ngày phát hành chọn theo ngày giờ VN: `releasedDate` `YYYY-MM-DD`, server lưu `releasedAt` là
 * 00:00:00 giờ VN của ngày đó.
 */

export const DOWNLOAD_URL_MAX_LENGTH = 2000;
export const RELEASE_NOTES_MAX_LENGTH = 5000;

export const DOWNLOAD_URL_MESSAGE = 'Link tải phải là địa chỉ http:// hoặc https://.';
export const DOWNLOAD_URL_TOO_LONG_MESSAGE = `Link tải tối đa ${DOWNLOAD_URL_MAX_LENGTH} ký tự.`;
export const RELEASED_DATE_REQUIRED_MESSAGE = 'Chọn ngày phát hành.';
export const RELEASED_DATE_MESSAGE = 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.';
/** Server báo ở trường của `PUT /settings/app` khi phiên bản chọn không có trong danh sách. */
export const APP_VERSION_NOT_LISTED_MESSAGE = 'Phiên bản chưa có trong danh sách.';
/** Server báo ở `minSupportedVersion` khi bản tối thiểu mới hơn bản mới nhất. */
export const APP_VERSION_ORDER_MESSAGE =
  'Phiên bản tối thiểu không được mới hơn phiên bản mới nhất.';
/** Server báo ở `latestVersion` khi có bản tối thiểu mà chưa chọn bản mới nhất (UX 4.6). */
export const APP_VERSION_LATEST_REQUIRED_MESSAGE =
  'Chọn phiên bản mới nhất trước khi đặt phiên bản tối thiểu.';

/** Số phiên bản Admin nhập hoặc chọn: trim rồi kiểm như `X-App-Version` (`appVersionSchema`). */
export const appVersionNumberSchema = z
  .string({ error: APP_VERSION_MESSAGE })
  .trim()
  .pipe(appVersionSchema);

/** Link tải: trim, tối đa 2000 ký tự, URL tuyệt đối `http://` hoặc `https://`. */
const downloadUrl = z
  .string({ error: DOWNLOAD_URL_MESSAGE })
  .trim()
  .max(DOWNLOAD_URL_MAX_LENGTH, { error: DOWNLOAD_URL_TOO_LONG_MESSAGE, abort: true })
  .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), {
    error: DOWNLOAD_URL_MESSAGE,
  });

/** Ngày phát hành `YYYY-MM-DD` có thật trên lịch. */
const releasedDate = z
  .string({ error: RELEASED_DATE_REQUIRED_MESSAGE })
  .refine(isCalendarDate, { error: RELEASED_DATE_MESSAGE });

/** Ghi chú phát hành tùy chọn: trim, `''` / null thành null. */
const releaseNotes = optionalText(trimmedText('Ghi chú phát hành', RELEASE_NOTES_MAX_LENGTH));

/** Body của `POST /app-versions`. Thiếu ghi chú thì null. */
export const appVersionCreateSchema = z.object({
  version: appVersionNumberSchema,
  releasedDate,
  downloadUrl,
  releaseNotes: releaseNotes.default(null),
});
export type AppVersionCreateInput = z.input<typeof appVersionCreateSchema>;
export type AppVersionCreate = z.output<typeof appVersionCreateSchema>;

/** Body của `PATCH /app-versions/:id`: chỉ các trường gửi lên mới đổi; không có `version`. */
export const appVersionUpdateSchema = z.object({
  releasedDate: releasedDate.optional(),
  downloadUrl: downloadUrl.optional(),
  releaseNotes: releaseNotes.optional(),
});
export type AppVersionUpdateInput = z.input<typeof appVersionUpdateSchema>;
export type AppVersionUpdate = z.output<typeof appVersionUpdateSchema>;

/**
 * Body của `PUT /settings/app`: thay cả nhóm, hai khóa bắt buộc, mỗi khóa là null (bỏ chọn, không
 * ép cập nhật) hoặc một số phiên bản. Server kiểm thêm: phiên bản có trong danh sách, có bản tối
 * thiểu thì phải có bản mới nhất, bản tối thiểu không mới hơn bản mới nhất.
 */
export const appSettingsSchema = z.object({
  latestVersion: appVersionNumberSchema.nullable(),
  minSupportedVersion: appVersionNumberSchema.nullable(),
});
export type AppSettingsInput = z.input<typeof appSettingsSchema>;

/** Nhóm cấu hình `app` (architecture mục 5). null = chưa chọn. */
export interface AppSettings {
  latestVersion: string | null;
  minSupportedVersion: string | null;
}

/** Một phiên bản của `GET /app-versions` (mới nhất theo semver trước). */
export interface AppVersionItem {
  id: string;
  /** Semver, không đổi sau khi tạo. */
  version: string;
  /** ISO 8601 (UTC): 00:00:00 giờ VN của ngày phát hành. */
  releasedAt: string;
  downloadUrl: string;
  releaseNotes: string | null;
  /** ISO 8601 (UTC). */
  createdAt: string;
}
