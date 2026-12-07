import type { AdminMe } from '@license-system/shared';
import { useAuthStore } from '../auth/auth-store';

/** Người dùng đang đăng nhập, `null` khi chưa có phiên. */
export function useMe(): AdminMe | null {
  return useAuthStore((state) => state.me);
}
