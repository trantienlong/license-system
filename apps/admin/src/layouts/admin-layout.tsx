import { Button, Dropdown, Flex, Layout, Menu, theme, Typography, type MenuProps } from 'antd';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useLogout } from '../api/admin-auth';
import { CHANGE_PASSWORD_PATH } from '../auth/require-auth';
import { LoginSummaryModal } from '../components/login-summary-modal';
import { NotificationBell } from '../components/notification-bell';
import { useMe } from '../hooks/use-me';
import { menuItems, pageForPath, submenuKeyForPath } from '../navigation';

const { Header, Sider, Content } = Layout;

const HEADER_HEIGHT = 64;
const SIDER_WIDTH = 220;
const CHANGE_PASSWORD_KEY = 'change-password';
const LOGOUT_KEY = 'logout';

const userMenuItems: MenuProps['items'] = [
  { key: CHANGE_PASSWORD_KEY, label: 'Đổi mật khẩu' },
  { key: LOGOUT_KEY, label: 'Đăng xuất' },
];

/**
 * Khung web admin (UX mục 2): header cố định (chuông thông báo trước menu người dùng), sidebar theo
 * vai trò, nội dung trang. Socket thông báo sống cùng chuông, tức cùng khung này. Hộp thoại tóm tắt
 * khi đăng nhập (Story 5.3) cũng nằm trong khung, nên không hiện ở `/change-password`.
 */
export function AdminLayout() {
  const me = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const { token } = theme.useToken();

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
      <Header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          height: HEADER_HEIGHT,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingInline: 24,
          background: token.colorBgContainer,
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <Typography.Text strong style={{ fontSize: 18 }}>
          License Admin
        </Typography.Text>
        <Flex align="center" gap={8}>
          <NotificationBell />
          <Dropdown menu={{ items: userMenuItems, onClick: onUserMenuClick }} trigger={['click']}>
            <Button type="text" loading={logout.isPending}>
              {me.fullName} ▾
            </Button>
          </Dropdown>
        </Flex>
      </Header>
      <Layout>
        <Sider
          width={SIDER_WIDTH}
          theme="light"
          style={{
            position: 'sticky',
            top: HEADER_HEIGHT,
            height: `calc(100vh - ${HEADER_HEIGHT}px)`,
            overflow: 'auto',
            borderRight: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          <Menu
            mode="inline"
            items={menuItems(me.role)}
            selectedKeys={activePage ? [activePage.path] : []}
            openKeys={openKeys}
            onOpenChange={setOpenKeys}
            onClick={({ key }) => navigate(key)}
            style={{ borderInlineEnd: 'none' }}
          />
        </Sider>
        <Content style={{ padding: 24 }}>
          <Outlet />
        </Content>
      </Layout>
      <LoginSummaryModal />
    </Layout>
  );
}
