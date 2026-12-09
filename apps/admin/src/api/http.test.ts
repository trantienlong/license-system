import { ErrorCode } from '@license-system/shared';
import axios from 'axios';
import { describe, expect, it } from 'vitest';
import { useAuthStore } from '../auth/auth-store';
import { ADMIN_ME, apiError, authHeader, mockApi, type FakeReply } from '../test-utils';
import { endSession, http, refreshAccessToken } from './http';
import { queryClient } from './query-client';

const OLD = 'old-token';
const NEW = 'new-token';

function startSession(token = OLD) {
  useAuthStore.getState().setSession(token, ADMIN_ME);
}

function refreshOk(token = NEW): FakeReply {
  return { status: 200, data: { accessToken: token, expiresIn: 900 } };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Request nghiệp vụ chỉ thành công khi gửi bằng token `NEW`. */
function okWithNewToken(url: string | undefined, auth: string | undefined): FakeReply {
  return auth === `Bearer ${NEW}`
    ? { status: 200, data: { url } }
    : apiError(401, ErrorCode.UNAUTHORIZED);
}

describe('http', () => {
  it('sends the access token from the store as a Bearer header', async () => {
    startSession();
    const api = mockApi(() => ({ status: 200, data: [] }));

    await http.get('/customers');

    expect(api.calls[0]?.baseURL).toBe('/api/admin');
    expect(authHeader(api.calls[0]!)).toBe(`Bearer ${OLD}`);
  });

  it('refreshes once for three concurrent 401s and retries all with the new token', async () => {
    startSession();
    const api = mockApi(async (config) => {
      if (config.url === '/auth/refresh') {
        await delay(20);
        return refreshOk();
      }
      return okWithNewToken(config.url, authHeader(config));
    });

    const responses = await Promise.all([http.get('/a'), http.get('/b'), http.get('/c')]);

    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(responses.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(responses.map((res) => res.data)).toEqual([{ url: '/a' }, { url: '/b' }, { url: '/c' }]);
    for (const url of ['/a', '/b', '/c']) {
      expect(api.callsTo(url).map(authHeader)).toEqual([`Bearer ${OLD}`, `Bearer ${NEW}`]);
    }
    expect(useAuthStore.getState().accessToken).toBe(NEW);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('retries a 401 sent with an outdated token using the current token, without refreshing', async () => {
    startSession();
    const api = mockApi((config) => {
      if (config.url === '/a') {
        // Token trong store đổi trong lúc request đang chạy.
        useAuthStore.getState().setAccessToken(NEW);
      }
      return okWithNewToken(config.url, authHeader(config));
    });

    const res = await http.get('/a');

    expect(res.status).toBe(200);
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
    expect(api.callsTo('/a').map(authHeader)).toEqual([`Bearer ${OLD}`, `Bearer ${NEW}`]);
  });

  it('rejects with the 401 when the retried request is still 401, without a second refresh', async () => {
    startSession();
    const api = mockApi((config) =>
      config.url === '/auth/refresh' ? refreshOk() : apiError(401, ErrorCode.UNAUTHORIZED),
    );

    const err: unknown = await http.get('/a').catch((e: unknown) => e);

    expect(axios.isAxiosError(err) && err.response?.status).toBe(401);
    expect(api.callsTo('/auth/refresh')).toHaveLength(1);
    expect(api.callsTo('/a')).toHaveLength(2);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it.each([
    ['401', 401, ErrorCode.UNAUTHORIZED, null],
    ['403', 403, ErrorCode.FORBIDDEN, null],
    ['403 ACCOUNT_DISABLED', 403, ErrorCode.ACCOUNT_DISABLED, ErrorCode.ACCOUNT_DISABLED],
  ] as const)(
    'ends the session and rejects every waiting request when refresh is rejected with %s',
    async (_name, status, code, endReason) => {
      startSession();
      queryClient.setQueryData(['cached'], 1);
      const api = mockApi(async (config) => {
        if (config.url === '/auth/refresh') {
          await delay(20);
          return apiError(status, code);
        }
        return apiError(401, ErrorCode.UNAUTHORIZED);
      });

      const results = await Promise.allSettled([http.get('/a'), http.get('/b'), http.get('/c')]);

      expect(api.callsTo('/auth/refresh')).toHaveLength(1);
      for (const result of results) {
        expect(result.status).toBe('rejected');
        const reason: unknown = result.status === 'rejected' ? result.reason : null;
        expect(axios.isAxiosError(reason) && reason.response?.status).toBe(status);
      }
      expect(useAuthStore.getState()).toMatchObject({
        status: 'anonymous',
        accessToken: null,
        me: null,
        endReason,
      });
      expect(queryClient.getQueryData(['cached'])).toBeUndefined();
    },
  );

  it.each([
    [
      '5xx',
      { status: 503, data: { error: { code: 'INTERNAL_ERROR', message: 'x', details: {} } } },
    ],
    ['network error', 'network'],
  ] as const)(
    'keeps the session and rejects with the refresh error on a temporary refresh failure (%s)',
    async (_name, refreshReply: FakeReply) => {
      startSession();
      queryClient.setQueryData(['cached'], 1);
      mockApi((config) =>
        config.url === '/auth/refresh' ? refreshReply : apiError(401, ErrorCode.UNAUTHORIZED),
      );

      const err: unknown = await http.get('/a').catch((e: unknown) => e);

      expect(axios.isAxiosError(err)).toBe(true);
      if (refreshReply === 'network') {
        expect(axios.isAxiosError(err) && err.response).toBeUndefined();
        expect(axios.isAxiosError(err) && err.config?.url).toBe('/auth/refresh');
      } else {
        expect(axios.isAxiosError(err) && err.response?.status).toBe(503);
      }
      expect(useAuthStore.getState()).toMatchObject({
        status: 'authenticated',
        accessToken: OLD,
        me: ADMIN_ME,
      });
      expect(queryClient.getQueryData(['cached'])).toBe(1);
    },
  );

  it('ends the session with ACCOUNT_DISABLED when any request gets 403 ACCOUNT_DISABLED', async () => {
    startSession();
    queryClient.setQueryData(['cached'], 1);
    const api = mockApi(() => apiError(403, ErrorCode.ACCOUNT_DISABLED));

    const err: unknown = await http.get('/customers').catch((e: unknown) => e);

    expect(axios.isAxiosError(err) && err.response?.status).toBe(403);
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'anonymous',
      accessToken: null,
      endReason: ErrorCode.ACCOUNT_DISABLED,
    });
    expect(queryClient.getQueryData(['cached'])).toBeUndefined();
  });

  it('keeps the session on a 403 that is not ACCOUNT_DISABLED', async () => {
    startSession();
    mockApi(() => apiError(403, ErrorCode.FORBIDDEN));

    await expect(http.get('/staff')).rejects.toMatchObject({ response: { status: 403 } });

    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('flags the user as having to change the password on 403 MUST_CHANGE_PASSWORD, keeping the session', async () => {
    startSession();
    queryClient.setQueryData(['cached'], 1);
    const api = mockApi(() => apiError(403, ErrorCode.MUST_CHANGE_PASSWORD));

    await expect(http.get('/customers')).rejects.toMatchObject({
      response: { status: 403, data: { error: { code: ErrorCode.MUST_CHANGE_PASSWORD } } },
    });

    expect(api.calls).toHaveLength(1);
    expect(api.callsTo('/auth/refresh')).toHaveLength(0);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      accessToken: OLD,
      me: { ...ADMIN_ME, mustChangePassword: true },
      endReason: null,
    });
    expect(queryClient.getQueryData(['cached'])).toBe(1);
  });

  it('does not end the session for 403 ACCOUNT_DISABLED from /auth/login', async () => {
    mockApi(() => apiError(403, ErrorCode.ACCOUNT_DISABLED));

    await expect(http.post('/auth/login', {})).rejects.toMatchObject({
      response: { status: 403 },
    });

    expect(useAuthStore.getState()).toMatchObject({ status: 'unknown', endReason: null });
  });

  it.each([
    ['get', '/auth/me'],
    ['post', '/auth/change-password'],
  ] as const)(
    'refreshes once and retries %s %s (Bearer auth endpoint) after a 401 with an expired token',
    async (method, url) => {
      startSession();
      const api = mockApi((config) =>
        config.url === '/auth/refresh'
          ? refreshOk()
          : okWithNewToken(config.url, authHeader(config)),
      );

      const res = method === 'get' ? await http.get(url) : await http.post(url, {});

      expect(res.status).toBe(200);
      expect(res.data).toEqual({ url });
      expect(api.callsTo('/auth/refresh')).toHaveLength(1);
      expect(api.callsTo(url).map(authHeader)).toEqual([`Bearer ${OLD}`, `Bearer ${NEW}`]);
      expect(api.callsTo(url).map((call) => call.method)).toEqual([method, method]);
      expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', accessToken: NEW });
    },
  );

  it.each([
    '/auth/login',
    '/auth/refresh',
    '/auth/logout',
    '/auth/logout?from=menu',
    '/auth/forgot-password',
    '/auth/forgot-password/status',
    '/auth/reset-password',
  ])('returns a 401 from %s as is, without refreshing', async (url) => {
    startSession();
    const api = mockApi(() => apiError(401, ErrorCode.INVALID_CREDENTIALS));

    await expect(http.post(url)).rejects.toMatchObject({
      response: { status: 401, data: { error: { code: ErrorCode.INVALID_CREDENTIALS } } },
    });

    expect(api.calls).toHaveLength(1);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('does not refresh a 401 when there is no session', async () => {
    useAuthStore.getState().clear();
    const api = mockApi(() => apiError(401, ErrorCode.UNAUTHORIZED));

    await expect(http.get('/customers')).rejects.toMatchObject({ response: { status: 401 } });

    expect(api.calls).toHaveLength(1);
  });

  it('shares one refresh request between concurrent callers and allows a new one afterwards', async () => {
    startSession();
    let issued = 0;
    const api = mockApi(async () => {
      issued += 1;
      await delay(10);
      return refreshOk(`token-${issued}`);
    });

    const [a, b] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);
    const c = await refreshAccessToken();

    expect([a, b, c]).toEqual(['token-1', 'token-1', 'token-2']);
    expect(api.callsTo('/auth/refresh')).toHaveLength(2);
    expect(api.calls[0]?.method).toBe('post');
    expect(useAuthStore.getState().accessToken).toBe('token-2');
  });

  it('does not put a token back into the store when the session ended during refresh', async () => {
    startSession();
    mockApi(async () => {
      endSession();
      return refreshOk();
    });

    await expect(refreshAccessToken()).resolves.toBe(NEW);

    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
  });
});
