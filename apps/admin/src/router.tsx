import { AdminRole } from '@license-system/shared';
import type { ComponentType } from 'react';
import { Route, Routes } from 'react-router';
import { CHANGE_PASSWORD_PATH, RequireAuth } from './auth/require-auth';
import { RequireRole } from './auth/require-role';
import { AdminLayout } from './layouts/admin-layout';
import { PAGES, type AppPage } from './navigation';
import { AuditPage } from './pages/audit/audit-page';
import { ChangePasswordPage } from './pages/change-password/change-password-page';
import { LoginPage } from './pages/login/login-page';
import { NotFoundPage } from './pages/not-found/not-found-page';
import { PlaceholderPage } from './pages/placeholder/placeholder-page';
import { SettingsPage } from './pages/settings/settings-page';
import { StaffPage } from './pages/staff/staff-page';

const ADMIN_ONLY: readonly AdminRole[] = [AdminRole.ADMIN];

/** Trang thật theo `path` của `PAGES`. Path chưa có ở đây hiện trang giữ chỗ. */
const PAGE_COMPONENTS: Readonly<Partial<Record<string, ComponentType>>> = {
  '/audit': AuditPage,
  '/settings': SettingsPage,
  '/staff': StaffPage,
};

function pageRoute(page: AppPage) {
  const Page = PAGE_COMPONENTS[page.path];
  return (
    <Route
      key={page.path}
      path={page.path}
      element={Page ? <Page /> : <PlaceholderPage title={page.title} />}
    />
  );
}

/**
 * Mọi route của web admin. Trang lấy từ `PAGES`; trang `adminOnly` nằm trong `RequireRole`.
 * `/change-password` cần đăng nhập nhưng nằm ngoài khung (không có sidebar), như trang đăng nhập.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path={CHANGE_PASSWORD_PATH} element={<ChangePasswordPage />} />
        <Route element={<AdminLayout />}>
          {PAGES.filter((page) => !page.adminOnly).map(pageRoute)}
          <Route element={<RequireRole roles={ADMIN_ONLY} />}>
            {PAGES.filter((page) => page.adminOnly).map(pageRoute)}
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
