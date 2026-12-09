import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, authHeader, mockApi, renderApp, type FakeReply } from '../../test-utils';

const STATUS_URL = '/auth/forgot-password/status';
const FORGOT_URL = '/auth/forgot-password';
const SENT = 'Nếu tài khoản có email, link đặt lại đã được gửi. Link hết hạn sau 30 phút.';
const CONTACT_ADMIN = 'Liên hệ Admin để đặt lại mật khẩu';

/** API giả: cờ SMTP theo `enabled`, `POST /auth/forgot-password` theo `forgotReply`. */
function forgotApi(enabled: boolean, forgotReply: FakeReply = { status: 204 }) {
  return mockApi((config) => {
    switch (config.url) {
      case STATUS_URL:
        return { status: 200, data: { enabled } };
      case FORGOT_URL:
        return forgotReply;
      default:
        return { status: 404, data: {} };
    }
  });
}

function submitUsername(username: string) {
  fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: username } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi link đặt lại' }));
}

describe('ForgotPasswordPage', () => {
  it('goes from /login to the form, sends the username and always shows the same notice', async () => {
    const api = forgotApi(true);
    renderApp('/login');

    fireEvent.click(await screen.findByRole('link', { name: 'Quên mật khẩu?' }));
    expect(await screen.findByRole('heading', { name: 'Quên mật khẩu' })).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên đăng nhập')).toHaveAttribute('autocomplete', 'username');

    submitUsername('  AdMin ');

    expect(await screen.findByText(SENT)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(SENT);
    // Form được thay bằng thông báo.
    expect(screen.queryByLabelText('Tên đăng nhập')).not.toBeInTheDocument();
    const [call] = api.callsTo(FORGOT_URL);
    expect(call?.method).toBe('post');
    // Body đi qua `adminForgotPasswordSchema` (trim, chữ thường), không kèm Bearer.
    expect(JSON.parse(call?.data as string)).toEqual({ username: 'admin' });
    expect(authHeader(call!)).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Về trang đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
  });

  it('only asks to contact the Admin when SMTP is not configured', async () => {
    const api = forgotApi(false);
    renderApp('/forgot-password');

    expect(await screen.findByText(CONTACT_ADMIN)).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên đăng nhập')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gửi link đặt lại' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Về trang đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo(FORGOT_URL)).toHaveLength(0);
  });

  it.each([
    ['429 RATE_LIMITED', apiError(429, ErrorCode.RATE_LIMITED), ERROR_MESSAGES.RATE_LIMITED],
    ['a network error', 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.'],
  ] as const)('shows the error of %s and keeps the form', async (_name, reply, message) => {
    forgotApi(true, reply);
    renderApp('/forgot-password');

    submitUsername('an');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Tên đăng nhập')).toBeInTheDocument();
    expect(screen.queryByText(SENT)).not.toBeInTheDocument();
  });

  it('asks for a username and sends nothing when it is blank', async () => {
    const api = forgotApi(true);
    renderApp('/forgot-password');

    submitUsername('   ');

    expect(await screen.findByText('Nhập tên đăng nhập')).toBeInTheDocument();
    expect(api.callsTo(FORGOT_URL)).toHaveLength(0);
  });

  it.each([
    ['loads', (): Promise<FakeReply> => new Promise<FakeReply>(() => undefined)],
    [
      'fails to load',
      (): Promise<FakeReply> => Promise.resolve(apiError(500, ErrorCode.INTERNAL_ERROR)),
    ],
  ])('shows the form while the status %s', async (_name, statusReply) => {
    const api = mockApi((config) =>
      config.url === STATUS_URL ? statusReply() : { status: 404, data: {} },
    );
    renderApp('/forgot-password');

    await waitFor(() => expect(api.callsTo(STATUS_URL)).toHaveLength(1));
    // Một nhịp để phản hồi (nếu có) kịp tới trang.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByLabelText('Tên đăng nhập')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi link đặt lại' })).toBeInTheDocument();
    expect(screen.queryByText(CONTACT_ADMIN)).not.toBeInTheDocument();
  });

  it('has a link back to /login under the form', async () => {
    forgotApi(true);
    renderApp('/forgot-password');

    fireEvent.click(screen.getByRole('button', { name: 'Về trang đăng nhập' }));

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
  });
});
