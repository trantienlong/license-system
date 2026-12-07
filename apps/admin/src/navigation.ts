import { AdminRole } from '@license-system/shared';
import type { MenuProps } from 'antd';

type MenuItem = NonNullable<MenuProps['items']>[number];

/** Vùng trên sidebar: nhóm chính, menu con "Thống kê", nhóm "Admin". */
export type PageSection = 'main' | 'stats' | 'admin';

export interface AppPage {
  path: string;
  title: string;
  section: PageSection;
  /** Chỉ ADMIN được mở. Route nằm trong `RequireRole`, menu ẩn với STAFF. */
  adminOnly: boolean;
}

/**
 * Nguồn duy nhất cho route và menu (UX mục 2). Thứ tự trong mảng là thứ tự trên menu.
 * Story sau thay trang giữ chỗ của route bằng trang thật, không đổi `path`.
 */
export const PAGES: readonly AppPage[] = [
  { path: '/', title: 'Dashboard', section: 'main', adminOnly: false },
  { path: '/customers', title: 'Khách hàng', section: 'main', adminOnly: false },
  { path: '/orders', title: 'Đơn hàng', section: 'main', adminOnly: false },
  { path: '/expiry', title: 'Lịch hết hạn', section: 'main', adminOnly: false },
  { path: '/stats/revenue', title: 'Doanh thu', section: 'stats', adminOnly: false },
  { path: '/stats/usage', title: 'Sử dụng', section: 'stats', adminOnly: false },
  { path: '/stats/logins', title: 'Đăng nhập', section: 'stats', adminOnly: false },
  { path: '/stats/accounts', title: 'Tài khoản', section: 'stats', adminOnly: false },
  { path: '/stats/commission', title: 'Hoa hồng', section: 'stats', adminOnly: false },
  { path: '/announcements', title: 'Thông báo app', section: 'main', adminOnly: false },
  { path: '/staff', title: 'Nhân viên', section: 'admin', adminOnly: true },
  { path: '/plans', title: 'Gói & giá', section: 'admin', adminOnly: true },
  { path: '/discounts', title: 'Mã giảm giá', section: 'admin', adminOnly: true },
  { path: '/app-versions', title: 'Phiên bản app', section: 'admin', adminOnly: true },
  { path: '/audit', title: 'Nhật ký', section: 'admin', adminOnly: true },
  // Nhân viên cũng thấy Thùng rác (chỉ khách của mình).
  { path: '/trash', title: 'Thùng rác', section: 'admin', adminOnly: false },
  { path: '/settings', title: 'Cấu hình', section: 'admin', adminOnly: true },
];

export const STATS_MENU_KEY = 'stats';
const STATS_MENU_LABEL = 'Thống kê';
const ADMIN_GROUP_KEY = 'admin';
const ADMIN_GROUP_LABEL = 'Admin';

function pageItem(page: AppPage): MenuItem {
  return { key: page.path, label: page.title };
}

/**
 * Mục sidebar theo vai trò. Key của mục là `path`. ADMIN có nhóm "Admin"; STAFF không có nhóm này,
 * chỉ thêm các trang không `adminOnly` của nhóm (Thùng rác) ở cuối.
 */
export function menuItems(role: AdminRole): MenuItem[] {
  const items: MenuItem[] = [];
  const statsPages = PAGES.filter((page) => page.section === 'stats');
  for (const page of PAGES) {
    if (page.section === 'main') {
      items.push(pageItem(page));
    } else if (page === statsPages[0]) {
      items.push({
        key: STATS_MENU_KEY,
        label: STATS_MENU_LABEL,
        children: statsPages.map(pageItem),
      });
    }
  }

  const adminPages = PAGES.filter((page) => page.section === 'admin');
  if (role === AdminRole.ADMIN) {
    items.push({
      type: 'group',
      key: ADMIN_GROUP_KEY,
      label: ADMIN_GROUP_LABEL,
      children: adminPages.map(pageItem),
    });
  } else {
    items.push(...adminPages.filter((page) => !page.adminOnly).map(pageItem));
  }
  return items;
}

/** Trang ứng với đường dẫn: trùng hẳn, hoặc trang cha gần nhất (`/customers/123` → Khách hàng). */
export function pageForPath(pathname: string): AppPage | undefined {
  let best: AppPage | undefined;
  for (const page of PAGES) {
    const matches =
      pathname === page.path || (page.path !== '/' && pathname.startsWith(`${page.path}/`));
    if (matches && (!best || page.path.length > best.path.length)) {
      best = page;
    }
  }
  return best;
}

/** Key menu con cần mở cho đường dẫn (hiện chỉ "Thống kê"). */
export function submenuKeyForPath(pathname: string): string | undefined {
  return pageForPath(pathname)?.section === 'stats' ? STATS_MENU_KEY : undefined;
}
