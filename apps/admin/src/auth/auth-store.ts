import type { AdminMe, ErrorCode } from '@license-system/shared';
import { create } from 'zustand';

/** `unknown`: chưa biết có phiên hay không (vừa mở trang), `RequireAuth` sẽ thử khôi phục. */
export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

export interface AuthState {
  status: AuthStatus;
  /** Access token chỉ nằm trong bộ nhớ, không lưu localStorage / sessionStorage. */
  accessToken: string | null;
  me: AdminMe | null;
  /** Lý do phiên bị kết thúc, để `/login` hiện thông điệp (hiện chỉ `ACCOUNT_DISABLED`). */
  endReason: ErrorCode | null;
  /**
   * Phiên kết thúc vì người dùng bấm "Đăng xuất": `RequireAuth` về `/login` không mang `state.from`,
   * để lần đăng nhập sau (có thể là người khác) vào `/`.
   */
  signedOut: boolean;
  setAccessToken(token: string): void;
  setSession(token: string, me: AdminMe): void;
  /** Cập nhật người dùng của phiên đang có (đổi mật khẩu xong, bị buộc đổi mật khẩu). */
  setMe(me: AdminMe): void;
  clear(reason?: ErrorCode): void;
  signOut(): void;
  clearEndReason(): void;
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: 'unknown',
  accessToken: null,
  me: null,
  endReason: null,
  signedOut: false,
  setAccessToken: (accessToken) => set({ accessToken }),
  setSession: (accessToken, me) =>
    set({ status: 'authenticated', accessToken, me, endReason: null, signedOut: false }),
  setMe: (me) => set({ me }),
  clear: (reason) =>
    set({
      status: 'anonymous',
      accessToken: null,
      me: null,
      endReason: reason ?? null,
      signedOut: false,
    }),
  signOut: () =>
    set({ status: 'anonymous', accessToken: null, me: null, endReason: null, signedOut: true }),
  clearEndReason: () => set({ endReason: null }),
}));
