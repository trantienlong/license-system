import { ErrorCode, NotificationEvent, type NotificationItem } from '@license-system/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LATEST_NOTIFICATIONS_QUERY,
  NOTIFICATIONS_KEY,
  UNREAD_COUNT_KEY,
  useUnreadCount,
} from '../api/notifications';
import { queryClient } from '../api/query-client';
import { AppProviders } from '../app-providers';
import { useAuthStore } from '../auth/auth-store';
import {
  STAFF_ME,
  apiError,
  fakeSockets,
  latestSocket,
  mockApi,
  type FakeHandler,
  type FakeReply,
} from '../test-utils';
import { SOCKET_RETRY_DELAY_MS, useSocket } from './use-socket';

const TOKEN = 'token-1';
const NEW_TOKEN = 'token-2';
const UNREAD_URL = '/notifications/unread-count';
const REFRESH_URL = '/auth/refresh';
const LIST_KEY = [...NOTIFICATIONS_KEY, 'list', LATEST_NOTIFICATIONS_QUERY];

const ITEM: NotificationItem = {
  id: '7a2d0000-0000-4000-8000-000000000001',
  type: 'EXPIRING_SOON',
  title: 'Sắp hết hạn',
  body: 'Khách KH000001 còn 2 ngày.',
  customerId: '8b3e0000-0000-4000-8000-000000000001',
  orderId: null,
  customer: { id: '8b3e0000-0000-4000-8000-000000000001', code: 'KH000001', fullName: 'Khách Một' },
  readAt: null,
  createdAt: '2026-12-15T04:55:00.000Z',
};

function wrapper({ children }: { children: ReactNode }) {
  return <AppProviders>{children}</AppProviders>;
}

/** API giả: số chưa đọc 3, refresh theo `refresh` (mặc định cấp token mới). */
function socketApi(
  refresh: FakeHandler = () => ({
    status: 200,
    data: { accessToken: NEW_TOKEN, expiresIn: 900 },
  }),
) {
  return mockApi((config) => {
    if (config.url === UNREAD_URL) {
      return { status: 200, data: { unread: 3 } };
    }
    if (config.url === REFRESH_URL) {
      return refresh(config);
    }
    return { status: 404, data: {} };
  });
}

/** Hook như trong chuông: số chưa đọc + socket. Phiên đã đăng nhập bằng `TOKEN`. */
function renderSocket() {
  useAuthStore.getState().setSession(TOKEN, STAFF_ME);
  const onNew = vi.fn();
  const hook = renderHook(
    () => {
      useUnreadCount();
      useSocket({ onNew });
    },
    { wrapper },
  );
  return { ...hook, socket: latestSocket(), onNew };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useSocket', () => {
  it('connects once to /ws, sending the current access token on every handshake', async () => {
    socketApi();
    const { socket } = renderSocket();

    expect(fakeSockets).toHaveLength(1);
    expect(socket.options.path).toBe('/ws');
    expect(typeof socket.options.auth).toBe('function');
    await expect(socket.resolveAuth()).resolves.toEqual({ token: TOKEN });

    useAuthStore.getState().setAccessToken(NEW_TOKEN);
    await expect(socket.resolveAuth()).resolves.toEqual({ token: NEW_TOKEN });
  });

  it('sets the badge from notification:count without counting notification:new', async () => {
    const api = socketApi();
    const { socket, onNew } = renderSocket();
    await waitFor(() => expect(queryClient.getQueryData(UNREAD_COUNT_KEY)).toEqual({ unread: 3 }));

    act(() => socket.serverEmit(NotificationEvent.COUNT, { unread: 7 }));
    expect(queryClient.getQueryData(UNREAD_COUNT_KEY)).toEqual({ unread: 7 });

    queryClient.setQueryData(LIST_KEY, { items: [], total: 0, page: 1, pageSize: 10 });
    act(() => socket.serverEmit(NotificationEvent.NEW, { notification: ITEM }));
    expect(onNew).toHaveBeenCalledWith(ITEM);
    expect(queryClient.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);
    // Badge chỉ đổi theo notification:count (không tự cộng), không gọi lại unread-count.
    expect(queryClient.getQueryData(UNREAD_COUNT_KEY)).toEqual({ unread: 7 });
    expect(api.callsTo(UNREAD_URL)).toHaveLength(1);
  });

  it('reloads the unread count and the list on every connection, the first one included', async () => {
    const api = socketApi();
    const { socket } = renderSocket();
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(1));
    queryClient.setQueryData(LIST_KEY, { items: [], total: 0, page: 1, pageSize: 10 });

    // Lần tải lúc mount có thể đã lỗi hoặc đã cũ (thông báo đẩy trước khi socket vào phòng).
    act(() => socket.serverConnect());
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(2));
    expect(queryClient.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);

    act(() => socket.serverDisconnect('transport close'));
    act(() => socket.serverConnect());

    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(3));
    expect(api.callsTo(REFRESH_URL)).toHaveLength(0);
  });

  it('refreshes the token once when the handshake is UNAUTHORIZED, reconnects with it and reloads the count', async () => {
    const api = socketApi();
    const { socket } = renderSocket();
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(1));
    act(() => socket.serverConnect());
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(2));

    // Mất kết nối, Socket.IO tự kết nối lại nhưng token trong bộ nhớ đã hết hạn.
    act(() => socket.serverDisconnect('transport close'));
    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));

    await waitFor(() => expect(socket.connectCalls).toBe(1));
    expect(api.callsTo(REFRESH_URL)).toHaveLength(1);
    await expect(socket.resolveAuth()).resolves.toEqual({ token: NEW_TOKEN });

    act(() => socket.serverConnect());
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(3));
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('refreshes again when the handshake is UNAUTHORIZED after a refresh that failed temporarily', async () => {
    let refreshes = 0;
    const api = socketApi((): FakeReply => {
      refreshes += 1;
      return refreshes === 1
        ? 'network'
        : { status: 200, data: { accessToken: NEW_TOKEN, expiresIn: 900 } };
    });
    const { socket } = renderSocket();
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(1));
    vi.useFakeTimers();

    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));
    await act(() => vi.advanceTimersByTimeAsync(SOCKET_RETRY_DELAY_MS));
    expect(socket.connectCalls).toBe(1);
    // Thử lại bằng token cũ (chưa làm mới được): bị từ chối, phải làm mới lại chứ không kết thúc phiên.
    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(api.callsTo(REFRESH_URL)).toHaveLength(2);
    expect(socket.connectCalls).toBe(2);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      accessToken: NEW_TOKEN,
    });
  });

  it('refreshes again when the handshake is UNAUTHORIZED after a transport error that followed a refresh', async () => {
    const api = socketApi();
    const { socket } = renderSocket();

    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));
    await waitFor(() => expect(socket.connectCalls).toBe(1));
    // Mất mạng lâu hơn hạn của token mới: Socket.IO tự thử lại, rồi bắt tay bị UNAUTHORIZED.
    act(() => socket.serverConnectError());
    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));

    await waitFor(() => expect(socket.connectCalls).toBe(2));
    expect(api.callsTo(REFRESH_URL)).toHaveLength(2);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('ends the session when the refreshed token is rejected again', async () => {
    const api = socketApi();
    const { socket } = renderSocket();

    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));
    await waitFor(() => expect(socket.connectCalls).toBe(1));
    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));

    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', endReason: null });
    expect(api.callsTo(REFRESH_URL)).toHaveLength(1);
  });

  it.each([
    ['401', apiError(401, ErrorCode.UNAUTHORIZED), null],
    ['403 ACCOUNT_DISABLED', apiError(403, ErrorCode.ACCOUNT_DISABLED), ErrorCode.ACCOUNT_DISABLED],
  ])(
    'ends the session (refresh %s) after an UNAUTHORIZED handshake',
    async (_name, reply, reason) => {
      const api = socketApi(() => reply);
      const { socket } = renderSocket();
      queryClient.setQueryData(['customers'], ['cached']);

      act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));

      await waitFor(() => expect(useAuthStore.getState().status).toBe('anonymous'));
      expect(useAuthStore.getState().endReason).toBe(reason);
      expect(queryClient.getQueryData(['customers'])).toBeUndefined();
      expect(api.callsTo(REFRESH_URL)).toHaveLength(1);
      expect(socket.connectCalls).toBe(0);
    },
  );

  it('refreshes and reconnects when the server disconnects the socket', async () => {
    const api = socketApi();
    const { socket } = renderSocket();
    act(() => socket.serverConnect());

    act(() => socket.serverDisconnect('io server disconnect'));

    await waitFor(() => expect(socket.connectCalls).toBe(1));
    expect(api.callsTo(REFRESH_URL)).toHaveLength(1);
  });

  it('ends the session when the server disconnects a disabled staff and the refresh is rejected', async () => {
    const api = socketApi(() => apiError(401, ErrorCode.UNAUTHORIZED));
    const { socket } = renderSocket();
    act(() => socket.serverConnect());

    act(() => socket.serverDisconnect('io server disconnect'));

    await waitFor(() => expect(useAuthStore.getState().status).toBe('anonymous'));
    expect(api.callsTo(REFRESH_URL)).toHaveLength(1);
    expect(socket.connectCalls).toBe(0);
  });

  it('ends the session with ACCOUNT_DISABLED without refreshing', async () => {
    const api = socketApi();
    const { socket } = renderSocket();

    act(() => socket.serverConnectError(ErrorCode.ACCOUNT_DISABLED));

    expect(useAuthStore.getState()).toMatchObject({
      status: 'anonymous',
      endReason: ErrorCode.ACCOUNT_DISABLED,
    });
    expect(api.callsTo(REFRESH_URL)).toHaveLength(0);
  });

  it('flags a forced password change on MUST_CHANGE_PASSWORD without refreshing', async () => {
    const api = socketApi();
    const { socket } = renderSocket();

    act(() => socket.serverConnectError(ErrorCode.MUST_CHANGE_PASSWORD));

    expect(useAuthStore.getState()).toMatchObject({
      status: 'authenticated',
      me: { ...STAFF_ME, mustChangePassword: true },
    });
    expect(api.callsTo(REFRESH_URL)).toHaveLength(0);
    expect(socket.connectCalls).toBe(0);
  });

  it('leaves a network error to the Socket.IO reconnection', async () => {
    const api = socketApi();
    const { socket } = renderSocket();
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(1));
    vi.useFakeTimers();

    act(() => socket.serverConnectError());
    await act(() => vi.advanceTimersByTimeAsync(SOCKET_RETRY_DELAY_MS));

    expect(api.callsTo(REFRESH_URL)).toHaveLength(0);
    expect(socket.connectCalls).toBe(0);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it.each<[string, (socket: ReturnType<typeof latestSocket>) => void, number]>([
    [
      'the refresh fails with a network error',
      (socket) => socket.serverConnectError(ErrorCode.UNAUTHORIZED),
      1,
    ],
    ['the handshake fails with another code', (socket) => socket.serverConnectError('BOOM'), 0],
  ])('tries again after 5 seconds when %s', async (_name, fail, refreshes) => {
    const api = socketApi((): FakeReply => 'network');
    const { socket } = renderSocket();
    await waitFor(() => expect(api.callsTo(UNREAD_URL)).toHaveLength(1));
    vi.useFakeTimers();

    act(() => fail(socket));
    await act(() => vi.advanceTimersByTimeAsync(SOCKET_RETRY_DELAY_MS - 1));
    expect(socket.connectCalls).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(socket.connectCalls).toBe(1);
    expect(api.callsTo(REFRESH_URL)).toHaveLength(refreshes);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('disconnects and drops its listeners on unmount, ignoring a refresh that ends later', async () => {
    let finishRefresh: (reply: FakeReply) => void = () => undefined;
    socketApi(
      () =>
        new Promise<FakeReply>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const { socket, unmount } = renderSocket();
    act(() => socket.serverConnectError(ErrorCode.UNAUTHORIZED));

    unmount();
    expect(socket.disconnectCalls).toBe(1);
    expect(socket.listenerCount()).toBe(0);

    await act(async () => {
      finishRefresh({ status: 200, data: { accessToken: NEW_TOKEN, expiresIn: 900 } });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(socket.connectCalls).toBe(0);
  });
});
