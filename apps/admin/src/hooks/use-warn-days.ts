import { DEFAULT_WARN_DAYS } from '@license-system/shared';
import { usePublicSettings } from '../api/settings';

/**
 * Ngưỡng "sắp hết hạn" (`warnDays`, FR-132) từ `GET /settings/public`, cho màu và nhãn theo số
 * ngày còn lại (UX mục 1.2). Chưa tải xong hoặc tải lỗi thì dùng mặc định `DEFAULT_WARN_DAYS`.
 */
export function useWarnDays(): number {
  const { data } = usePublicSettings();
  return data?.license.warnDays ?? DEFAULT_WARN_DAYS;
}
