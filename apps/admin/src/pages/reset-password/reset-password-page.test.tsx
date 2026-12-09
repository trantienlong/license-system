import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryClient } from '../../api/query-client';
import { useAuthStore } from '../../auth/auth-store';
import {
  ADMIN_ME,
  apiError,
  authHeader,
  mockApi,
  renderApp,
  type FakeReply,
} from '../../test-utils';

const RESET_URL = '/auth/reset-password';
const NEW_PASSWORD = 'Moi-1234';
const LINK_INVALID = 'Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng';
const RESET_DONE = 'Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới';

/** API giả: `POST /auth/reset-password` theo `resetReply`, cờ SMTP tắt, đăng nhập sai. */
function resetApi(resetReply: FakeReply) {
  return mockApi((config) => {
    switch (config.url) {
      case RESET_URL:
        return resetReply;
      case '/auth/forgot-password/status':
        return { status: 200, data: { enabled: true } };
      case '/auth/login':
        return apiError(401, ErrorCode.INVALID_CREDENTIALS);
      default:
        return { status: 404, data: {} };
    }
  });
}

function fill(newPassword: string, confirmPassword = newPassword) {
  fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
    target: { value: confirmPassword },
  });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu' }));
}

/** Chờ ô có nhãn `label` báo lỗi `message` (dòng lỗi dưới ô, gắn với ô qua `aria-describedby`). */
async function expectFieldError(label: string, message: string) {
  await waitFor(() => {
    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(message);
  });
}

describe('ResetPasswordPage', () => {
  it('shows the form with new-password fields', () => {
    renderApp('/reset-password?token=abc');

    expect(screen.getByRole('heading', { name: 'Đặt lại mật khẩu' })).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
    for (const label of ['Mật khẩu mới', 'Nhập lại mật khẩu mới']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('autocomplete', 'new-password');
      expect(screen.getByLabelText(label)).toHaveAttribute('type', 'password');
    }
  });

  it('resets the password, then shows /login with the success notice', async () => {
    const api = resetApi({ status: 204 });
    renderApp('/reset-password?token=abc');

    fill(NEW_PASSWORD);
    submit();

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(RESET_DONE);
    const [call] = api.callsTo(RESET_URL);
    expect(call?.method).toBe('post');
    expect(JSON.parse(call?.data as string)).toEqual({ token: 'abc', newPassword: NEW_PASSWORD });
    expect(authHeader(call!)).toBeUndefined();
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });

    // Lần đăng nhập đầu tiên thay thông báo thành công bằng kết quả của nó.
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'an' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'sai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(ERROR_MESSAGES.INVALID_CREDENTIALS),
    );
    expect(screen.queryByText(RESET_DONE)).not.toBeInTheDocument();
  });

  it('ends a session open in this tab, since the server revoked every session', async () => {
    resetApi({ status: 204 });
    queryClient.setQueryData(['settings', 'public'], { company: {}, license: { warnDays: 2 } });
    renderApp('/reset-password?token=abc', { me: ADMIN_ME, accessToken: 'old-token' });

    fill(NEW_PASSWORD);
    submit();

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.getByText(RESET_DONE)).toBeInTheDocument();
    expect(useAuthStore.getState()).toMatchObject({
      status: 'anonymous',
      accessToken: null,
      me: null,
    });
    expect(queryClient.getQueryData(['settings', 'public'])).toBeUndefined();
  });

  it('replaces the form when the API answers RESET_TOKEN_INVALID, and goes back to /login', async () => {
    resetApi(apiError(400, ErrorCode.RESET_TOKEN_INVALID));
    renderApp('/reset-password?token=abc');

    fill(NEW_PASSWORD);
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(LINK_INVALID);
    expect(screen.queryByLabelText('Mật khẩu mới')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đặt lại mật khẩu' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Về trang đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByText(RESET_DONE)).not.toBeInTheDocument();
  });

  it.each([
    ['without a token', '/reset-password'],
    ['with an empty token', '/reset-password?token='],
    ['with a token over 128 characters', `/reset-password?token=${'t'.repeat(129)}`],
  ])('shows the invalid-link notice %s, without calling the API', async (_name, path) => {
    const api = resetApi({ status: 204 });
    renderApp(path);

    expect(screen.getByRole('alert')).toHaveTextContent(LINK_INVALID);
    expect(screen.queryByLabelText('Mật khẩu mới')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Về trang đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo(RESET_URL)).toHaveLength(0);
  });

  it('keeps the form and shows the message for another error', async () => {
    resetApi(apiError(500, ErrorCode.INTERNAL_ERROR));
    renderApp('/reset-password?token=abc');

    fill(NEW_PASSWORD);
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.INTERNAL_ERROR);
    expect(screen.getByLabelText('Mật khẩu mới')).toBeInTheDocument();
  });

  it.each([
    [
      'a 7-character password',
      ['1234567', '1234567'],
      'Mật khẩu mới',
      'Mật khẩu mới phải có ít nhất 8 ký tự.',
    ],
    [
      'a confirmation that does not match',
      [NEW_PASSWORD, `${NEW_PASSWORD}x`],
      'Nhập lại mật khẩu mới',
      'Mật khẩu nhập lại không khớp.',
    ],
  ] as const)(
    'shows the error under the field and sends nothing for %s',
    async (_name, [password, confirm], label, message) => {
      const api = resetApi({ status: 204 });
      renderApp('/reset-password?token=abc');

      fill(password, confirm);
      submit();

      await expectFieldError(label, message);
      expect(api.callsTo(RESET_URL)).toHaveLength(0);
    },
  );

  it('shows the required messages and sends nothing when the fields are empty', async () => {
    const api = resetApi({ status: 204 });
    renderApp('/reset-password?token=abc');

    submit();

    await expectFieldError('Mật khẩu mới', 'Nhập mật khẩu mới');
    await expectFieldError('Nhập lại mật khẩu mới', 'Nhập lại mật khẩu mới');
    expect(api.callsTo(RESET_URL)).toHaveLength(0);
  });
});
