import { AdminRole } from '@license-system/shared';
import { Route, Routes } from 'react-router';
import { RequireAuth } from './auth/require-auth';
import { RequireRole } from './auth/require-role';
import { AdminLayout } from './layouts/admin-layout';
import { PAGES, type AppPage } from './navigation';
import { LoginPage } from './pages/login/login-page';
import { NotFoundPage } from './pages/not-found/not-found-page';
import { PlaceholderPage } from './pages/placeholder/placeholder-page';

const ADMIN_ONLY: readonly AdminRole[] = [AdminRole.ADMIN];

function pageRoute(page: AppPage) {
  return (
    <Route key={page.path} path={page.path} element={<PlaceholderPage title={page.title} />} />
  );
}

/** Mọi route của web admin. Trang lấy từ `PAGES`; trang `adminOnly` nằm trong `RequireRole`. */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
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
