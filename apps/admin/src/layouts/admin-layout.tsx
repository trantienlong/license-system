import {
  AppstoreOutlined,
  BarChartOutlined,
  CalendarOutlined,
  CloudUploadOutlined,
  DashboardOutlined,
  DeleteOutlined,
  FileSearchOutlined,
  IdcardOutlined,
  NotificationOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
  TagsOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Avatar, Button, Dropdown, Flex, Layout, Menu, type MenuProps } from 'antd';
import dayjs from 'dayjs';
import { useState, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useLogout } from '../api/admin-auth';
import { CHANGE_PASSWORD_PATH } from '../auth/require-auth';
import { LoginSummaryModal } from '../components/login-summary-modal';
import { NotificationBell } from '../components/notification-bell';
import { useMe } from '../hooks/use-me';
import { menuItems, pageForPath, STATS_MENU_KEY, submenuKeyForPath } from '../navigation';
import { BRAND } from '../theme';
import { VN_TZ } from '../utils/vn-time';

const { Header, Sider, Content } = Layout;

const SIDER_WIDTH = 248;
const CHANGE_PASSWORD_KEY = 'change-password';
const LOGOUT_KEY = 'logout';

const userMenuItems: MenuProps['items'] = [
  { key: CHANGE_PASSWORD_KEY, label: 'Đổi mật khẩu' },
  { key: LOGOUT_KEY, label: 'Đăng xuất' },
];

/**
 * Icon của mục sidebar theo key (`path` của trang, hoặc key menu con "Thống kê"). `aria-hidden` để
 * tên truy cập của mục menu vẫn chỉ là nhãn tiếng Việt.
 */
const MENU_ICONS: Readonly<Record<string, ReactNode>> = {
  '/': <DashboardOutlined aria-hidden />,
  '/customers': <TeamOutlined aria-hidden />,
  '/orders': <ShoppingCartOutlined aria-hidden />,
  '/expiry': <CalendarOutlined aria-hidden />,
  [STATS_MENU_KEY]: <BarChartOutlined aria-hidden />,
  '/announcements': <NotificationOutlined aria-hidden />,
  '/staff': <IdcardOutlined aria-hidden />,
  '/plans': <AppstoreOutlined aria-hidden />,
  '/discounts': <TagsOutlined aria-hidden />,
  '/app-versions': <CloudUploadOutlined aria-hidden />,
  '/audit': <FileSearchOutlined aria-hidden />,
  '/trash': <DeleteOutlined aria-hidden />,
  '/settings': <SettingOutlined aria-hidden />,
};

type MenuItem = NonNullable<MenuProps['items']>[number];

/** Gắn icon cho mục cấp một và mục trong nhóm "Admin"; mục con của "Thống kê" không có icon. */
function withIcons(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    if (!item || !('key' in item)) {
      return item;
    }
    if ('type' in item && item.type === 'group') {
      return { ...item, children: withIcons(item.children ?? []) };
    }
    const icon = MENU_ICONS[String(item.key)];
    return icon ? { ...item, icon } : item;
  });
}

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** "Thứ Hai, 15/12/2026" theo giờ VN. */
function todayLabel(): string {
  const now = dayjs().tz(VN_TZ);
  return `${WEEKDAYS[now.day()]}, ${now.format('DD/MM/YYYY')}`;
}

/** Chữ cái đầu của từ cuối trong họ tên (tên gọi), viết hoa, cho avatar. */
function initialOf(fullName: string): string {
  const last = fullName.trim().split(/\s+/).at(-1) ?? '';
  return last.charAt(0).toUpperCase() || '?';
}

/**
 * Khung web admin (UX mục 2): sidebar tối theo vai trò (thương hiệu ở trên, icon từng mục), header
 * cố định (ngày hôm nay; chuông thông báo trước menu người dùng), nội dung trang. Socket thông báo
 * sống cùng chuông, tức cùng khung này. Hộp thoại tóm tắt khi đăng nhập (Story 5.3) cũng nằm trong
 * khung, nên không hiện ở `/change-password`. Kiểu dáng ở `src/styles/app.css` (`.app-*`).
 */
export function AdminLayout() {
  const me = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();

  const activeSubmenu = submenuKeyForPath(location.pathname);
  const [openKeys, setOpenKeys] = useState<string[]>(activeSubmenu ? [activeSubmenu] : []);
  const [lastSubmenu, setLastSubmenu] = useState(activeSubmenu);
  // Sang một trang thuộc menu con (ví dụ từ link trong trang) thì mở menu con đó.
  if (activeSubmenu !== lastSubmenu) {
    setLastSubmenu(activeSubmenu);
    if (activeSubmenu && !openKeys.includes(activeSubmenu)) {
      setOpenKeys([...openKeys, activeSubmenu]);
    }
  }

  if (!me) {
    return null;
  }
  const activePage = pageForPath(location.pathname);

  const onUserMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === CHANGE_PASSWORD_KEY) {
      navigate(CHANGE_PASSWORD_PATH);
    } else if (key === LOGOUT_KEY) {
      logout.mutate();
    }
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        width={SIDER_WIDTH}
        theme="dark"
        className="app-sider"
        style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'hidden' }}
      >
        <div className="app-brand">
          <span className="app-brand-mark" aria-hidden="true">
            L
          </span>
          <div>
            <div className="app-brand-name">License Admin</div>
            <div className="app-brand-sub">Quản lý bản quyền</div>
          </div>
        </div>
        <div className="app-sider-menu">
          <Menu
            theme="dark"
            mode="inline"
            items={withIcons(menuItems(me.role))}
            selectedKeys={activePage ? [activePage.path] : []}
            openKeys={openKeys}
            onOpenChange={setOpenKeys}
            onClick={({ key }) => navigate(key)}
            style={{ borderInlineEnd: 'none' }}
          />
        </div>
      </Sider>
      <Layout>
        <Header className="app-header">
          <span className="app-today">{todayLabel()}</span>
          <Flex align="center" gap={8}>
            <NotificationBell />
            <Dropdown menu={{ items: userMenuItems, onClick: onUserMenuClick }} trigger={['click']}>
              <Button type="text" className="app-user-btn" loading={logout.isPending}>
                <Avatar size={30} aria-hidden="true" style={{ background: BRAND.primary }}>
                  {initialOf(me.fullName)}
                </Avatar>
                {me.fullName} ▾
              </Button>
            </Dropdown>
          </Flex>
        </Header>
        <Content style={{ padding: 24 }}>
          <div className="app-content">
            <Outlet />
          </div>
        </Content>
      </Layout>
      <LoginSummaryModal />
    </Layout>
  );
}
