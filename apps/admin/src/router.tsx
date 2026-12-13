import { AdminRole } from '@license-system/shared';
import type { ComponentType } from 'react';
import { Route, Routes } from 'react-router';
import { CHANGE_PASSWORD_PATH, RequireAuth } from './auth/require-auth';
import { RequireRole } from './auth/require-role';
import { ALL_NOTIFICATIONS_PATH } from './components/notification-bell';
import { AdminLayout } from './layouts/admin-layout';
import { PAGES, type AppPage } from './navigation';
import { AnnouncementsPage } from './pages/announcements/announcements-page';
import { AppVersionsPage } from './pages/app-versions/app-versions-page';
import { AuditPage } from './pages/audit/audit-page';
import { ChangePasswordPage } from './pages/change-password/change-password-page';
import { CustomerDetailPage } from './pages/customers/customer-detail-page';
import { CustomersPage } from './pages/customers/customers-page';
import { DashboardPage } from './pages/dashboard/dashboard-page';
import { DiscountsPage } from './pages/discounts/discounts-page';
import { ExpiryPage } from './pages/expiry/expiry-page';
import { ForgotPasswordPage } from './pages/forgot-password/forgot-password-page';
import { LoginPage } from './pages/login/login-page';
import { NotFoundPage } from './pages/not-found/not-found-page';
import { NotificationsPage } from './pages/notifications/notifications-page';
import { OrdersPage } from './pages/orders/orders-page';
import { PlaceholderPage } from './pages/placeholder/placeholder-page';
import { PlansPage } from './pages/plans/plans-page';
import { ResetPasswordPage } from './pages/reset-password/reset-password-page';
import { SettingsPage } from './pages/settings/settings-page';
import { StaffPage } from './pages/staff/staff-page';
import { AccountsPage } from './pages/stats/accounts-page';
import { CommissionPage } from './pages/stats/commission-page';
import { LoginsPage } from './pages/stats/logins-page';
import { RevenuePage } from './pages/stats/revenue-page';
import { UsagePage } from './pages/stats/usage-page';
import { TrashPage } from './pages/trash/trash-page';

const ADMIN_ONLY: readonly AdminRole[] = [AdminRole.ADMIN];

/** Trang thật theo `path` của `PAGES`. Path chưa có ở đây hiện trang giữ chỗ. */
const PAGE_COMPONENTS: Readonly<Partial<Record<string, ComponentType>>> = {
  '/': DashboardPage,
  '/announcements': AnnouncementsPage,
  '/app-versions': AppVersionsPage,
  '/audit': AuditPage,
  '/customers': CustomersPage,
  '/discounts': DiscountsPage,
  '/expiry': ExpiryPage,
  '/orders': OrdersPage,
  '/plans': PlansPage,
  '/settings': SettingsPage,
  '/staff': StaffPage,
  '/stats/accounts': AccountsPage,
  '/stats/commission': CommissionPage,
  '/stats/logins': LoginsPage,
  '/stats/revenue': RevenuePage,
  '/stats/usage': UsagePage,
  '/trash': TrashPage,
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
 * `/login`, `/forgot-password`, `/reset-password` công khai (ngoài `RequireAuth`).
 * `/change-password` cần đăng nhập nhưng nằm ngoài khung (không có sidebar), như trang đăng nhập.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<RequireAuth />}>
        <Route path={CHANGE_PASSWORD_PATH} element={<ChangePasswordPage />} />
        <Route element={<AdminLayout />}>
          {PAGES.filter((page) => !page.adminOnly).map(pageRoute)}
          {/* Trang con: menu chọn mục cha theo `pageForPath` (`/customers/:id` → Khách hàng). */}
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
          {/* Ngoài menu (UX mục 2), mở từ [Xem tất cả] của chuông (Story 5.3). */}
          <Route path={ALL_NOTIFICATIONS_PATH} element={<NotificationsPage />} />
          <Route element={<RequireRole roles={ADMIN_ONLY} />}>
            {PAGES.filter((page) => page.adminOnly).map(pageRoute)}
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
