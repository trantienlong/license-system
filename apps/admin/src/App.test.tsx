import { ErrorCode } from '@license-system/shared';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { ADMIN_ME, apiError, mockApi } from './test-utils';

describe('App', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('shows the login page at /login when there is no session to restore', async () => {
    mockApi(() => apiError(401, ErrorCode.UNAUTHORIZED));

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
  });

  it('restores the session from the refresh cookie and shows the dashboard', async () => {
    mockApi((config) =>
      config.url === '/auth/refresh'
        ? { status: 200, data: { accessToken: 'token', expiresIn: 900 } }
        : { status: 200, data: ADMIN_ME },
    );

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('License Admin')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });
});
