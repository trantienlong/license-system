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
const FORGOT_STATUS_URL = '/auth/forgot-password/status';
const CONTACT_ADMIN = 'Liên hệ Admin để đặt lại mật khẩu';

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
      case FORGOT_STATUS_URL:
        return { status: 200, data: { enabled: false } };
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
    // Chỉ có lời gọi đọc cờ quên mật khẩu, không có đăng nhập.
    expect(api.calls.map((call) => call.url)).toEqual([FORGOT_STATUS_URL]);
  });

  it('treats a blank username as empty', async () => {
    const api = loginApi({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } });
    renderApp('/login');

    fillAndSubmit('   ', 'x');

    expect(await screen.findByText('Nhập tên đăng nhập')).toBeInTheDocument();
    expect(api.callsTo('/auth/login')).toHaveLength(0);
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

  describe('forgot password hint', () => {
    it('shows the "Quên mật khẩu?" link when SMTP is configured and opens /forgot-password', async () => {
      const api = mockApi((config) =>
        config.url === FORGOT_STATUS_URL
          ? { status: 200, data: { enabled: true } }
          : { status: 404, data: {} },
      );
      renderApp('/login');

      const link = await screen.findByRole('link', { name: 'Quên mật khẩu?' });
      expect(screen.queryByText(CONTACT_ADMIN)).not.toBeInTheDocument();
      expect(api.callsTo(FORGOT_STATUS_URL)).toHaveLength(1);
      expect(authHeader(api.callsTo(FORGOT_STATUS_URL)[0]!)).toBeUndefined();

      fireEvent.click(link);
      expect(await screen.findByRole('heading', { name: 'Quên mật khẩu' })).toBeInTheDocument();
    });

    it.each([
      ['SMTP is not configured', { status: 200, data: { enabled: false } }],
      ['the status fails to load', apiError(500, ErrorCode.INTERNAL_ERROR)],
      ['the network is down', 'network'],
    ] as const)('asks to contact the Admin when %s', async (_name, reply) => {
      mockApi((config) => (config.url === FORGOT_STATUS_URL ? reply : { status: 404, data: {} }));
      renderApp('/login');

      expect(await screen.findByText(CONTACT_ADMIN)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Quên mật khẩu?' })).not.toBeInTheDocument();
    });

    it('shows neither the link nor the contact text while the status loads', async () => {
      const api = mockApi(() => new Promise<FakeReply>(() => undefined));
      renderApp('/login');

      await waitFor(() => expect(api.callsTo(FORGOT_STATUS_URL)).toHaveLength(1));
      expect(screen.queryByRole('link', { name: 'Quên mật khẩu?' })).not.toBeInTheDocument();
      expect(screen.queryByText(CONTACT_ADMIN)).not.toBeInTheDocument();
    });

    it('does not load the status when an authenticated user is sent away from /login', async () => {
      const api = mockApi(() => ({ status: 404, data: {} }));
      renderApp('/login', { me: ADMIN_ME });

      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(api.callsTo(FORGOT_STATUS_URL)).toHaveLength(0);
    });
  });
});
