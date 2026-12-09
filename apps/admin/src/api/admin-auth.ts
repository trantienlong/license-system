import type {
  AdminChangePasswordInput,
  AdminForgotPasswordInput,
  AdminLoginInput,
  AdminMe,
  AdminResetPasswordInput,
  AdminTokenResponse,
  ForgotPasswordStatus,
} from '@license-system/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../auth/auth-store';
import { http, refreshAccessToken, sessionEndReason, signOutSession } from './http';

export async function login(input: AdminLoginInput): Promise<AdminTokenResponse> {
  const { data } = await http.post<AdminTokenResponse>('/auth/login', input);
  return data;
}

export async function logout(): Promise<void> {
  await http.post('/auth/logout');
}

/** `GET /auth/me` với access token đang có trong store. */
export async function fetchMe(): Promise<AdminMe> {
  const { data } = await http.get<AdminMe>('/auth/me');
  return data;
}

/** Tự đổi mật khẩu. Server trả `AdminMe` mới (`mustChangePassword: false`). */
export async function changePassword(input: AdminChangePasswordInput): Promise<AdminMe> {
  const { data } = await http.post<AdminMe>('/auth/change-password', input);
  return data;
}

/** `GET /auth/forgot-password/status` (công khai): SMTP đã cấu hình chưa. */
export async function fetchForgotPasswordStatus(): Promise<ForgotPasswordStatus> {
  const { data } = await http.get<ForgotPasswordStatus>('/auth/forgot-password/status');
  return data;
}

/** `POST /auth/forgot-password` (công khai). Server luôn trả 204, có gửi email hay không. */
export async function requestPasswordReset(input: AdminForgotPasswordInput): Promise<void> {
  await http.post('/auth/forgot-password', input);
}

/** `POST /auth/reset-password` (công khai): đặt mật khẩu mới bằng token của link trong email. */
export async function resetPassword(input: AdminResetPasswordInput): Promise<void> {
  await http.post('/auth/reset-password', input);
}

/**
 * Khôi phục phiên khi mở lại trang (F5): refresh bằng cookie rồi lấy người dùng. Lỗi bất kỳ thì
 * phiên thành `anonymous` (về `/login`).
 */
export async function restoreSession(): Promise<AdminMe> {
  try {
    const accessToken = await refreshAccessToken();
    const me = await fetchMe();
    useAuthStore.getState().setSession(accessToken, me);
    return me;
  } catch (err) {
    useAuthStore.getState().clear(sessionEndReason(err));
    throw err;
  }
}

export interface LoginResult {
  accessToken: string;
  me: AdminMe;
}

/** Đăng nhập rồi lấy người dùng. Trang đăng nhập gọi `setSession` khi thành công. */
export function useLogin() {
  return useMutation({
    mutationFn: async (input: AdminLoginInput): Promise<LoginResult> => {
      const { accessToken } = await login(input);
      useAuthStore.getState().setAccessToken(accessToken);
      try {
        return { accessToken, me: await fetchMe() };
      } catch (err) {
        useAuthStore.getState().clear(sessionEndReason(err));
        throw err;
      }
    },
  });
}

/**
 * Đăng xuất. Request lỗi vẫn kết thúc phiên phía trình duyệt. `RequireAuth` đưa về `/login` không
 * mang `state.from` (store ghi nhận `signedOut`).
 */
export function useLogout() {
  return useMutation({
    mutationFn: logout,
    onSettled: signOutSession,
  });
}

/**
 * Đổi mật khẩu. Thành công thì cập nhật người dùng trong store bằng `AdminMe` server trả về (tắt
 * cờ buộc đổi), phiên hiện tại giữ nguyên.
 */
export function useChangePassword() {
  return useMutation({
    mutationFn: changePassword,
    onSuccess: (me) => useAuthStore.getState().setMe(me),
  });
}

/** Chỉ chạy khi trạng thái phiên là `unknown`. Một lần cho mỗi lần tải trang. */
export function useRestoreSession() {
  const status = useAuthStore((state) => state.status);
  return useQuery({
    queryKey: ['admin-auth', 'restore'],
    queryFn: restoreSession,
    enabled: status === 'unknown',
    gcTime: 0,
  });
}

/** Cờ "Quên mật khẩu?" của trang đăng nhập: `enabled` khi SMTP đã cấu hình. */
export function useForgotPasswordStatus() {
  return useQuery({
    queryKey: ['admin-auth', 'forgot-password-status'],
    queryFn: fetchForgotPasswordStatus,
  });
}

/** Gửi link đặt lại mật khẩu tới email của tài khoản (nếu có). */
export function useRequestPasswordReset() {
  return useMutation({ mutationFn: requestPasswordReset });
}

/**
 * Đặt lại mật khẩu. Thành công thì server đã thu hồi mọi phiên của người dùng, nên kết thúc cả phiên
 * phía trình duyệt (nếu có) như khi đăng xuất.
 */
export function useResetPassword() {
  return useMutation({
    mutationFn: resetPassword,
    onSuccess: signOutSession,
  });
}
