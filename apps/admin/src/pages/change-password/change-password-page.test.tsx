import { ErrorCode, type AdminMe } from '@license-system/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAuthStore } from '../../auth/auth-store';
import { STAFF_ME, apiError, authHeader, mockApi, renderApp } from '../../test-utils';

const FORCED_ME: AdminMe = { ...STAFF_ME, mustChangePassword: true };
const TEMP_PASSWORD = 'Tam-123456';
const NEW_PASSWORD = 'mat-khau-moi-1';

function fill(currentPassword: string, newPassword: string, confirmPassword = newPassword) {
  fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
    target: { value: currentPassword },
  });
  fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
    target: { value: confirmPassword },
  });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
}

/** Chờ ô có nhãn `label` báo lỗi `message` (dòng lỗi dưới ô, gắn với ô qua `aria-describedby`). */
async function expectFieldError(label: string, message: string) {
  await waitFor(() => {
    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(message);
  });
}

describe('ChangePasswordPage', () => {
  it('shows the forced form: title, name, temp-password notice and the logout link', async () => {
    renderApp('/change-password', { me: FORCED_ME });

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.getByText(FORCED_ME.fullName)).toBeInTheDocument();
    expect(
      screen.getByText('Bạn đang dùng mật khẩu tạm. Đổi mật khẩu để tiếp tục.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveAttribute(
      'autocomplete',
      'current-password',
    );
    expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Mật khẩu mới')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Nhập lại mật khẩu mới')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quay lại' })).not.toBeInTheDocument();
    // Ngoài khung web admin: không có header, không có sidebar.
    expect(screen.queryByText('License Admin')).not.toBeInTheDocument();
  });

  it('enters after login with a forced account: the change-password page, not the Dashboard', async () => {
    const api = mockApi((config) => {
      switch (config.url) {
        case '/auth/login':
          return { status: 200, data: { accessToken: 'login-token', expiresIn: 900 } };
        case '/auth/me':
          return { status: 200, data: FORCED_ME };
        default:
          return { status: 404, data: {} };
      }
    });
    renderApp('/login');

    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'an' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: TEMP_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
    expect(api.callsTo('/auth/me')).toHaveLength(1);
  });

  it('goes to the Dashboard after a forced change, then lets the user open other pages', async () => {
    const api = mockApi((config) =>
      config.url === '/auth/change-password'
        ? { status: 200, data: STAFF_ME }
        : { status: 404, data: {} },
    );
    renderApp('/', { me: FORCED_ME, accessToken: 'forced-token' });
    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();

    fill(TEMP_PASSWORD, NEW_PASSWORD);
    submit();

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(await screen.findByText('Đã đổi mật khẩu.')).toBeInTheDocument();
    const [call] = api.callsTo('/auth/change-password');
    expect(call?.method).toBe('post');
    expect(authHeader(call!)).toBe('Bearer forced-token');
    // Gửi qua `adminChangePasswordSchema`: không có ô nhập lại.
    expect(JSON.parse(call?.data as string)).toEqual({
      currentPassword: TEMP_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      accessToken: 'forced-token',
      me: STAFF_ME,
    });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Khách hàng' }));
    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
  });

  it.each([
    [
      'a 7-character new password',
      [TEMP_PASSWORD, '1234567', '1234567'],
      'Mật khẩu mới',
      'Mật khẩu mới phải có ít nhất 8 ký tự.',
    ],
    [
      'a new password equal to the current one',
      [TEMP_PASSWORD, TEMP_PASSWORD, TEMP_PASSWORD],
      'Mật khẩu mới',
      'Mật khẩu mới phải khác mật khẩu hiện tại.',
    ],
    [
      'a confirmation that does not match',
      [TEMP_PASSWORD, NEW_PASSWORD, `${NEW_PASSWORD}x`],
      'Nhập lại mật khẩu mới',
      'Mật khẩu nhập lại không khớp.',
    ],
  ] as const)(
    'shows the error under the field and sends nothing for %s',
    async (_name, [current, next, confirm], field, message) => {
      const api = mockApi(() => ({ status: 200, data: STAFF_ME }));
      renderApp('/change-password', { me: FORCED_ME });

      fill(current, next, confirm);
      submit();

      await expectFieldError(field, message);
      expect(api.calls).toHaveLength(0);
      expect(screen.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    },
  );

  it('shows the required messages and sends nothing when the fields are empty', async () => {
    const api = mockApi(() => ({ status: 200, data: STAFF_ME }));
    renderApp('/change-password', { me: STAFF_ME });

    submit();

    for (const [field, message] of [
      ['Mật khẩu hiện tại', 'Nhập mật khẩu hiện tại'],
      ['Mật khẩu mới', 'Nhập mật khẩu mới'],
      ['Nhập lại mật khẩu mới', 'Nhập lại mật khẩu mới'],
    ] as const) {
      await expectFieldError(field, message);
    }
    expect(api.calls).toHaveLength(0);
  });

  it('shows the server message for INVALID_CURRENT_PASSWORD and stays on the page', async () => {
    const api = mockApi(() => apiError(400, ErrorCode.INVALID_CURRENT_PASSWORD));
    renderApp('/change-password', { me: FORCED_ME });

    fill('mat-khau-sai', NEW_PASSWORD);
    submit();

    expect(await screen.findByText('Mật khẩu hiện tại không đúng.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    // 400 không làm mới token.
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
    expect(useAuthStore.getState().me).toEqual(FORCED_ME);
  });

  it('logs out from the forced page', async () => {
    const api = mockApi(() => ({ status: 204 }));
    renderApp('/change-password', { me: FORCED_ME });

    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo('/auth/logout')).toHaveLength(1);
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', signedOut: true });
  });

  it('offers "Quay lại" instead of the notice when the change is voluntary', async () => {
    mockApi(() => ({ status: 404, data: {} }));
    renderApp('/change-password', { me: STAFF_ME });

    expect(
      screen.queryByText('Bạn đang dùng mật khẩu tạm. Đổi mật khẩu để tiếp tục.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });
});
