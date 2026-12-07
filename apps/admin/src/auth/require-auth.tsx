import { Spin } from 'antd';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useRestoreSession } from '../api/admin-auth';
import { useAuthStore } from './auth-store';

/** State của `/login`: trang bị chặn, để đăng nhập xong quay lại. */
export interface LoginLocationState {
  from?: string;
}

/**
 * Route layout cho mọi trang cần đăng nhập. Chưa biết phiên thì khôi phục (refresh + me),
 * không có phiên thì về `/login`. Bị chặn thì `/login` nhớ trang đang mở; đăng xuất chủ động thì không.
 */
export function RequireAuth() {
  const status = useAuthStore((state) => state.status);
  const signedOut = useAuthStore((state) => state.signedOut);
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
  return <Outlet />;
}
