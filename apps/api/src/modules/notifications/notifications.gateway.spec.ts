import { Logger } from '@nestjs/common';
import { ERROR_MESSAGES, ErrorCode, NotificationEvent } from '@license-system/shared';
import type { AccessTokenService } from '../../common/auth/access-token.service';
import type { AdminUserCache, CachedAdminUser } from '../../common/auth/admin-user.cache';
import {
  NotificationsGateway,
  type NotificationsServer,
  type NotificationsSocket,
  userRoom,
} from './notifications.gateway';

const USER_ID = '6f1c0000-0000-4000-8000-000000000002';
const TOKEN = 'access-token';
const PAYLOAD = { sub: USER_ID, iat: 1, exp: 2 };

function cachedUser(overrides: Partial<CachedAdminUser> = {}): CachedAdminUser {
  return {
    id: USER_ID,
    username: 'an',
    fullName: 'Nguyễn Văn An',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    deletedAt: null,
    ...overrides,
  };
}

type Middleware = (socket: NotificationsSocket, next: (err?: Error) => void) => void;

/** Gateway với token, cache giả và server Socket.IO giả (ghi lại middleware, phòng, sự kiện). */
function setup({
  payload = PAYLOAD as typeof PAYLOAD | null,
  user = cachedUser() as CachedAdminUser | null | Error,
} = {}) {
  const accessTokens = { verify: jest.fn(() => payload) };
  const users = {
    get: jest.fn(() => (user instanceof Error ? Promise.reject(user) : Promise.resolve(user))),
  };
  const gateway = new NotificationsGateway(
    accessTokens as unknown as AccessTokenService,
    users as unknown as AdminUserCache,
  );
  const middlewares: Middleware[] = [];
  const emit = jest.fn();
  const disconnectSockets = jest.fn();
  const server = {
    use: jest.fn((fn: Middleware) => middlewares.push(fn)),
    to: jest.fn(() => ({ emit })),
    in: jest.fn(() => ({ disconnectSockets })),
  };
  gateway.server = server as unknown as NotificationsServer;
  gateway.afterInit(gateway.server);
  return { gateway, accessTokens, users, server, middlewares, emit, disconnectSockets };
}

/** Chạy middleware bắt tay với `auth` cho trước; trả lỗi truyền cho `next` (undefined nếu qua). */
async function handshake(middleware: Middleware | undefined, auth: Record<string, unknown>) {
  const socket = { handshake: { auth }, data: {} } as unknown as NotificationsSocket;
  const err = await new Promise<(Error & { data?: unknown }) | undefined>((resolve) => {
    middleware?.(socket, resolve);
  });
  return { err, socket };
}

describe('NotificationsGateway handshake', () => {
  it('registers exactly one middleware on the server', () => {
    const { server, middlewares } = setup();
    expect(server.use).toHaveBeenCalledTimes(1);
    expect(middlewares).toHaveLength(1);
  });

  it('accepts an active user and stores the user id on the socket', async () => {
    const { middlewares, accessTokens, users } = setup();
    const { err, socket } = await handshake(middlewares[0], { token: TOKEN });
    expect(err).toBeUndefined();
    expect(socket.data).toEqual({ userId: USER_ID });
    expect(accessTokens.verify).toHaveBeenCalledWith(TOKEN);
    expect(users.get).toHaveBeenCalledWith(USER_ID);
  });

  it.each([
    ['no auth.token', {}],
    ['an empty token', { token: '' }],
    ['a non-string token', { token: 123 }],
  ])('rejects %s with UNAUTHORIZED without verifying', async (_name, auth) => {
    const { middlewares, accessTokens, users } = setup();
    const { err, socket } = await handshake(middlewares[0], auth);
    expect(err?.message).toBe(ERROR_MESSAGES.UNAUTHORIZED);
    expect(err?.data).toEqual({ code: ErrorCode.UNAUTHORIZED });
    expect(socket.data).toEqual({});
    expect(accessTokens.verify).not.toHaveBeenCalled();
    expect(users.get).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired token with UNAUTHORIZED before reading the user', async () => {
    const { middlewares, users } = setup({ payload: null });
    const { err } = await handshake(middlewares[0], { token: TOKEN });
    expect(err?.data).toEqual({ code: ErrorCode.UNAUTHORIZED });
    expect(users.get).not.toHaveBeenCalled();
  });

  it('rejects a token of a user that does not exist with UNAUTHORIZED', async () => {
    const { middlewares } = setup({ user: null });
    const { err } = await handshake(middlewares[0], { token: TOKEN });
    expect(err?.data).toEqual({ code: ErrorCode.UNAUTHORIZED });
  });

  it('rejects with UNAUTHORIZED when reading the user fails, logging without the token', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const { middlewares } = setup({ user: new Error('db down') });
      const { err } = await handshake(middlewares[0], { token: TOKEN });
      expect(err?.data).toEqual({ code: ErrorCode.UNAUTHORIZED });
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(log.mock.calls)).toContain('db down');
      expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    ['disabled', { isActive: false }],
    ['soft-deleted', { deletedAt: new Date('2026-12-01T00:00:00Z') }],
  ])('rejects a %s user with ACCOUNT_DISABLED', async (_name, overrides) => {
    const { middlewares } = setup({ user: cachedUser(overrides) });
    const { err, socket } = await handshake(middlewares[0], { token: TOKEN });
    expect(err?.message).toBe(ERROR_MESSAGES.ACCOUNT_DISABLED);
    expect(err?.data).toEqual({ code: ErrorCode.ACCOUNT_DISABLED });
    expect(socket.data).toEqual({});
  });

  it('rejects a user who must change the password with MUST_CHANGE_PASSWORD', async () => {
    const { middlewares } = setup({ user: cachedUser({ mustChangePassword: true }) });
    const { err } = await handshake(middlewares[0], { token: TOKEN });
    expect(err?.message).toBe(ERROR_MESSAGES.MUST_CHANGE_PASSWORD);
    expect(err?.data).toEqual({ code: ErrorCode.MUST_CHANGE_PASSWORD });
  });

  it('checks a disabled account before the forced password change, like JwtAdminGuard', async () => {
    const { middlewares } = setup({
      user: cachedUser({ isActive: false, mustChangePassword: true }),
    });
    const { err } = await handshake(middlewares[0], { token: TOKEN });
    expect(err?.data).toEqual({ code: ErrorCode.ACCOUNT_DISABLED });
  });
});

describe('NotificationsGateway rooms and events', () => {
  it('puts a connected socket into the room of its user', () => {
    const { gateway } = setup();
    const join = jest.fn();
    gateway.handleConnection({ data: { userId: USER_ID }, join } as unknown as NotificationsSocket);
    expect(join).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(userRoom(USER_ID)).toBe(`user:${USER_ID}`);
  });

  it('emits only to the room of the recipient', () => {
    const { gateway, server, emit } = setup();
    gateway.emitToUser(USER_ID, NotificationEvent.COUNT, { unread: 3 });
    expect(server.to).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(emit).toHaveBeenCalledWith('notification:count', { unread: 3 });
  });

  it('disconnects every socket of a user, closing the connection', () => {
    const { gateway, server, disconnectSockets } = setup();
    gateway.disconnectUser(USER_ID);
    expect(server.in).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });
});
