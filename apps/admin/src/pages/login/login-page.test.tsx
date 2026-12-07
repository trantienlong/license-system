import { ErrorCode } from '@license-system/shared';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { http } from '../../api/http';
import { useAuthStore } from '../../auth/auth-store';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  authHeader,
  mockApi,
  renderApp,
  type FakeReply,
} from '../../test-utils';

const TOKEN = 'login-token';

function fillAndSubmit(username: string, password: string) {
  fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}

function loginApi(loginReply: FakeReply, me = ADMIN_ME) {
  return mockApi((config) => {
    switch (config.url) {
      case '/auth/login':
        return loginReply;
      case '/auth/me':
        return { status: 200, data: me };
      case '/auth/refresh':
        return apiError(401, ErrorCode.UNAUTHORIZED);
      default:
        return { status: 404, data: {} };
    }
  });
}

describe('LoginPage', () => {
  it('shows the login form', () => {
    renderApp('/login');

    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên đăng nhập')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Tên đăng nhập')).toHaveAttribute('maxlength', '100');
    expect(screen.getByLabelText('Mật khẩu')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('Mật khẩu')).toHaveAttribute('type', 'password');
  });

  it('enters the admin shell after login 200 and me 200', async () => {
    const api = loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } });
    renderApp('/login');

    fillAndSubmit('  AdMin ', 'Mật khẩu 1');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
    expect(screen.getByText(`${ADMIN_ME.fullName} ▾`)).toBeInTheDocument();
    // Giá trị đi qua `adminLoginSchema` (trim, chữ thường) trước khi gửi.
    expect(JSON.parse(api.callsTo('/auth/login')[0]?.data as string)).toEqual({
      username: 'admin',
      password: 'Mật khẩu 1',
    });
    expect(authHeader(api.callsTo('/auth/me')[0]!)).toBe(`Bearer ${TOKEN}`);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      accessToken: TOKEN,
      me: ADMIN_ME,
    });
  });

  it.each([
    [
      '401 INVALID_CREDENTIALS',
      apiError(401, ErrorCode.INVALID_CREDENTIALS),
      'Sai tên đăng nhập hoặc mật khẩu.',
    ],
    [
      '423 ACCOUNT_TEMP_LOCKED',
      apiError(423, ErrorCode.ACCOUNT_TEMP_LOCKED),
      'Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.',
    ],
    [
      '403 ACCOUNT_DISABLED',
      apiError(403, ErrorCode.ACCOUNT_DISABLED),
      'Tài khoản đã bị khóa. Liên hệ Admin.',
    ],
    ['a network error', 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.'],
  ] as const)('shows the message for %s and stays on /login', async (_name, reply, message) => {
    const api = loginApi(reply);
    renderApp('/login');

    fillAndSubmit('admin', 'sai');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
    expect(api.callsTo('/auth/me')).toHaveLength(0);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('shows required messages and sends nothing when the fields are empty', async () => {
    const api = loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } });
    renderApp('/login');

    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByText('Nhập tên đăng nhập')).toBeInTheDocument();
    expect(screen.getByText('Nhập mật khẩu')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('treats a blank username as empty', async () => {
    const api = loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } });
    renderApp('/login');

    fillAndSubmit('   ', 'x');

    expect(await screen.findByText('Nhập tên đăng nhập')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('returns to the page that required login', async () => {
    loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } }, STAFF_ME);
    renderApp('/customers');

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    fillAndSubmit('an', 'mật khẩu');

    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it('goes to the Dashboard after login when the blocked page was //customers/123', async () => {
    loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } }, STAFF_ME);
    renderApp('//customers/123');

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    fillAndSubmit('an', 'mật khẩu');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText(`${STAFF_ME.fullName} ▾`)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('redirects an authenticated user from /login to /', () => {
    renderApp('/login', { me: ADMIN_ME });

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên đăng nhập')).not.toBeInTheDocument();
  });

  it('shows ACCOUNT_DISABLED after being signed out while working, and clears it on resubmit', async () => {
    mockApi((config) =>
      config.url === '/customers'
        ? apiError(403, ErrorCode.ACCOUNT_DISABLED)
        : { status: 404, data: {} },
    );
    renderApp('/customers', { me: STAFF_ME });
    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();

    await act(async () => {
      await http.get('/customers').catch(() => undefined);
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tài khoản đã bị khóa. Liên hệ Admin.',
    );
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();

    // Gửi lại: thông điệp cũ biến mất ngay, sau đó chỉ còn lỗi của lần gửi mới.
    let resolveLogin: (reply: FakeReply) => void = () => {};
    mockApi((config) =>
      config.url === '/auth/login'
        ? new Promise<FakeReply>((resolve) => {
            resolveLogin = resolve;
          })
        : { status: 404, data: {} },
    );
    fillAndSubmit('an', 'sai');
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await act(async () => {
      resolveLogin(apiError(401, ErrorCode.INVALID_CREDENTIALS));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Sai tên đăng nhập hoặc mật khẩu.');
  });
});
