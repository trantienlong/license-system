import { AdminRole } from '@license-system/shared';
import { describe, expect, it } from 'vitest';
import { PAGES, menuItems, pageForPath, submenuKeyForPath } from './navigation';

/** Cây menu rút gọn thành nhãn để so sánh. */
function labels(items: ReturnType<typeof menuItems>): unknown[] {
  return items.map((item) => {
    if (item && 'children' in item && item.children) {
      return { [String(item.label)]: labels(item.children) };
    }
    return item && 'label' in item ? item.label : null;
  });
}

const MAIN = [
  'Dashboard',
  'Khách hàng',
  'Đơn hàng',
  'Lịch hết hạn',
  { 'Thống kê': ['Doanh thu', 'Sử dụng', 'Đăng nhập', 'Tài khoản', 'Hoa hồng'] },
  'Thông báo app',
];

describe('navigation', () => {
  it('builds the ADMIN menu with the Admin group', () => {
    expect(labels(menuItems(AdminRole.ADMIN))).toEqual([
      ...MAIN,
      {
        Admin: [
          'Nhân viên',
          'Gói & giá',
          'Mã giảm giá',
          'Phiên bản app',
          'Nhật ký',
          'Thùng rác',
          'Cấu hình',
        ],
      },
    ]);
    const adminGroup = menuItems(AdminRole.ADMIN).at(-1);
    expect(adminGroup && 'type' in adminGroup && adminGroup.type).toBe('group');
  });

  it('builds the STAFF menu without the Admin group, with Thùng rác last', () => {
    expect(labels(menuItems(AdminRole.STAFF))).toEqual([...MAIN, 'Thùng rác']);
  });

  it('marks exactly the admin pages as adminOnly', () => {
    expect(PAGES.filter((page) => page.adminOnly).map((page) => page.path)).toEqual([
      '/staff',
      '/plans',
      '/discounts',
      '/app-versions',
      '/audit',
      '/settings',
    ]);
  });

  it('has unique paths', () => {
    const paths = PAGES.map((page) => page.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each([
    ['/', '/'],
    ['/customers', '/customers'],
    ['/customers/123', '/customers'],
    ['/stats/usage', '/stats/usage'],
    ['/abc', undefined],
    ['/customersx', undefined],
  ])('maps %s to the page %s', (pathname, expected) => {
    expect(pageForPath(pathname)?.path).toBe(expected);
  });

  it('opens the Thống kê submenu only for stats pages', () => {
    expect(submenuKeyForPath('/stats/logins')).toBe('stats');
    expect(submenuKeyForPath('/orders')).toBeUndefined();
  });
});
