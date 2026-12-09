import { Spin } from 'antd';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useRestoreSession } from '../api/admin-auth';
import { useAuthStore } from './auth-store';

/** Trang đổi mật khẩu: người dùng bị buộc đổi mật khẩu chỉ mở được trang này. */
export const CHANGE_PASSWORD_PATH = '/change-password';

/** State của `/login`. */
export interface LoginLocationState {
  /** Trang bị chặn, để đăng nhập xong quay lại. */
  from?: string;
  /** Vừa đặt lại mật khẩu qua link email: `/login` báo thành công. */
  passwordReset?: boolean;
}

/**
 * Route layout cho mọi trang cần đăng nhập. Chưa biết phiên thì khôi phục (refresh + me),
 * không có phiên thì về `/login`. Bị chặn thì `/login` nhớ trang đang mở; đăng xuất chủ động thì không.
 * Người dùng có `mustChangePassword` mở trang khác thì về `/change-password` (FR-11).
 */
export function RequireAuth() {
  const status = useAuthStore((state) => state.status);
  const signedOut = useAuthStore((state) => state.signedOut);
  const mustChangePassword = useAuthStore((state) => state.me?.mustChangePassword === true);
  const location = useLocation();
  useRestoreSession();

  if (status === 'unknown') {
    return <Spin fullscreen size="large" description="Đang tải…" />;
  }
  if (status === 'anonymous') {
    if (signedOut) {
      return <Navigate to="/login" replace />;
    }
    const state: LoginLocationState = {
      from: `${location.pathname}${location.search}${location.hash}`,
    };
    return <Navigate to="/login" replace state={state} />;
  }
  if (mustChangePassword && location.pathname !== CHANGE_PASSWORD_PATH) {
    return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  }
  return <Outlet />;
}
