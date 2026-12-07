import { ErrorCode } from '@license-system/shared';
import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { http } from '../api/http';
import { queryClient } from '../api/query-client';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  authHeader,
  mockApi,
  renderApp,
  type FakeReply,
} from '../test-utils';
import { useAuthStore } from './auth-store';

const TOKEN = 'restored-token';

describe('RequireAuth', () => {
  it('restores the session on reload: spinner, then refresh and me, then the page', async () => {
    let resolveRefresh: (reply: FakeReply) => void = () => {};
    const api = mockApi((config) => {
      if (config.url === '/auth/refresh') {
        return new Promise<FakeReply>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (config.url === '/auth/me') {
        return { status: 200, data: STAFF_ME };
      }
      return { status: 404, data: {} };
    });

    renderApp('/customers');

    expect(document.querySelector('.ant-spin')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Khách hàng' })).not.toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('/auth/refresh')).toHaveLength(1));
    expect(document.querySelector('.ant-spin')).toBeInTheDocument();
    await act(async () => {
      resolveRefresh({ status: 200, data: { accessToken: TOKEN, expiresIn: 900 } });
    });

    expect(await screen.findByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();
    expect(screen.getByText(`${STAFF_ME.fullName} ▾`)).toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(api.callsTo('/auth/me')).toHaveLength(1);
    expect(authHeader(api.callsTo('/auth/me')[0]!)).toBe(`Bearer ${TOKEN}`);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      accessToken: TOKEN,
      me: STAFF_ME,
    });
  });

  it.each([
    ['refresh 401', apiError(401, ErrorCode.UNAUTHORIZED)],
    ['refresh 403', apiError(403, ErrorCode.FORBIDDEN)],
    ['refresh 5xx', apiError(500, ErrorCode.INTERNAL_ERROR)],
    ['refresh network error', 'network'],
  ] as const)('sends the user to /login when %s on reload', async (_name, refreshReply) => {
    const api = mockApi((config) =>
      config.url === '/auth/refresh' ? refreshReply : { status: 200, data: ADMIN_ME },
    );

    renderApp('/orders');

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Đơn hàng' })).not.toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(api.callsTo('/auth/me')).toHaveLength(0);
    expect(useAuthStore.getState().status).toBe('anonymous');
    // Không hiện lý do: phiên chỉ là đã hết.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the user to /login when me fails after a successful refresh', async () => {
    const api = mockApi((config) =>
      config.url === '/auth/refresh'
        ? { status: 200, data: { accessToken: TOKEN, expiresIn: 900 } }
        : apiError(500, ErrorCode.INTERNAL_ERROR),
    );

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('shows why on /login when the account was disabled before reload', async () => {
    mockApi(() => apiError(403, ErrorCode.ACCOUNT_DISABLED));

    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tài khoản đã bị khóa. Liên hệ Admin.',
    );
  });

  it('shows the login form when a request gets 401 and refresh is rejected with 401', async () => {
    queryClient.setQueryData(['customers'], ['cached']);
    const api = mockApi(() => apiError(401, ErrorCode.UNAUTHORIZED));
    renderApp('/customers', { me: STAFF_ME, accessToken: 'expired-token' });
    expect(screen.getByRole('heading', { name: 'Khách hàng' })).toBeInTheDocument();

    await act(async () => {
      await http.get('/customers').catch(() => undefined);
    });

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Khách hàng' })).not.toBeInTheDocument();
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(queryClient.getQueryData(['customers'])).toBeUndefined();
  });

  it('does not restore again once the session is known', () => {
    const api = mockApi(() => ({ status: 200, data: {} }));

    renderApp('/', { me: ADMIN_ME });

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
