import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import type { SessionEndReason } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';
import { AllowClientMustChangePassword } from './allow-client-must-change-password.decorator';
import {
  CLIENT_LOG_HEADER_MAX_LENGTH,
  type ClientRequest,
  hashSessionToken,
  sessionEndedCode,
} from './client-request';
import { ClientSessionGuard } from './client-session.guard';

const TOKEN = 'tok-SECRET-abcdefghijklmnopqrstuvwxyz012345';
const TOKEN_HASH = hashSessionToken(TOKEN);
const FINGERPRINT = 'a'.repeat(64);
const OTHER_FINGERPRINT = 'b'.repeat(64);
const SESSION_ID = 'c0de0000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '6f1c0000-0000-4000-8000-000000000002';
const DEVICE_ID = 'a3b90000-0000-4000-8000-000000000003';
const IP = '203.0.113.7';

interface SessionRow {
  id: string;
  customerId: string;
  deviceId: string;
  endedAt: Date | null;
  endReason: SessionEndReason | null;
  device: { fingerprintHash: string; revokedAt: Date | null };
  customer: { mustChangePassword: boolean };
}

function sessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: SESSION_ID,
    customerId: CUSTOMER_ID,
    deviceId: DEVICE_ID,
    endedAt: null,
    endReason: null,
    device: { fingerprintHash: FINGERPRINT, revokedAt: null },
    customer: { mustChangePassword: false },
    ...overrides,
  };
}

/**
 * Prisma giả chỉ có `clientSession.findUnique`. Đọc bất kỳ thuộc tính nào khác (update, create,
 * $transaction, model khác, …) thì ném lỗi: guard không được ghi DB.
 */
function strictPrisma(row: SessionRow | null) {
  const findUnique = jest.fn().mockResolvedValue(row);
  const clientSession = new Proxy(
    { findUnique },
    {
      get(target, prop) {
        if (prop === 'findUnique') return target.findUnique;
        throw new Error(`guard touched prisma.clientSession.${String(prop)}`);
      },
    },
  );
  const prisma = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'clientSession') return clientSession;
        if (prop === 'then') return undefined;
        throw new Error(`guard touched prisma.${String(prop)}`);
      },
    },
  ) as unknown as PrismaService;
  return { prisma, findUnique };
}

function setup(row: SessionRow | null) {
  const { prisma, findUnique } = strictPrisma(row);
  const warn = jest.fn();
  const logger = { setContext: jest.fn(), warn } as unknown as PinoLogger;
  const reflector = new Reflector();
  const getAllAndOverride = jest.spyOn(reflector, 'getAllAndOverride');
  return {
    guard: new ClientSessionGuard(prisma, logger, reflector),
    findUnique,
    warn,
    getAllAndOverride,
  };
}

/** Route không có `@AllowClientMustChangePassword()` (như check, heartbeat, account). */
class PlainController {
  check(): void {}
}

/** Change-password, logout của Story 3.6: decorator gắn ở method. */
class ClientAuthLikeController {
  @AllowClientMustChangePassword()
  changePassword(): void {}

  check(): void {}
}

/** Decorator gắn ở class: mọi method được qua. */
@AllowClientMustChangePassword()
class AllowedClassController {
  logout(): void {}
}

interface Route {
  handler: () => void;
  cls: new () => unknown;
}

const PLAIN_ROUTE: Route = { handler: PlainController.prototype.check, cls: PlainController };

type Headers = Record<string, string | undefined>;

function request(headers: Headers = {}): ClientRequest {
  const all: Headers = {
    authorization: `Bearer ${TOKEN}`,
    'x-device-fingerprint': FINGERPRINT,
    'x-app-version': '1.2.0',
    ...headers,
  };
  const defined = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined));
  return {
    headers: defined,
    method: 'POST',
    path: '/api/client/license/check',
    ips: [IP],
    ip: '127.0.0.1',
  } as unknown as ClientRequest;
}

function contextOf(req: ClientRequest, route: Route = PLAIN_ROUTE): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => route.handler,
    getClass: () => route.cls,
  } as unknown as ExecutionContext;
}

/** Context không có `getHandler` / `getClass`: guard tra metadata thì ném lỗi. */
function contextWithoutMetadata(req: ClientRequest): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }
  throw new Error('guard did not throw');
}

function logLine(warn: jest.Mock): Record<string, unknown> {
  expect(warn).toHaveBeenCalledTimes(1);
  const [fields, msg] = warn.mock.calls[0] as [Record<string, unknown>, string];
  expect(msg).toBe('Client request rejected');
  const text = JSON.stringify(warn.mock.calls);
  expect(text).not.toContain(TOKEN);
  expect(text).not.toContain(TOKEN_HASH);
  return fields;
}

describe('sessionEndedCode', () => {
  it.each<[SessionEndReason | null, ErrorCode]>([
    ['DEVICE_REVOKED', ErrorCode.DEVICE_REVOKED],
    ['PASSWORD_RESET', ErrorCode.PASSWORD_RESET],
    ['KICKED_BY_NEW_LOGIN', ErrorCode.SESSION_REVOKED],
    ['LOGOUT', ErrorCode.SESSION_REVOKED],
    ['REVOKED_BY_ADMIN', ErrorCode.SESSION_REVOKED],
    ['ACCOUNT_DELETED', ErrorCode.SESSION_REVOKED],
    [null, ErrorCode.SESSION_REVOKED],
  ])('maps %s to %s', (reason, code) => {
    expect(sessionEndedCode(reason)).toBe(code);
  });
});

describe('hashSessionToken', () => {
  it('is the lowercase hex sha256 of the token', () => {
    expect(hashSessionToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('ClientSessionGuard', () => {
  it('attaches the session context and reads only the session by token hash', async () => {
    const { guard, findUnique, warn } = setup(sessionRow());
    const req = request();

    await expect(guard.canActivate(contextOf(req))).resolves.toBe(true);

    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique.mock.calls[0][0]).toMatchObject({
      where: { tokenHash: TOKEN_HASH },
      select: { customer: { select: { mustChangePassword: true } } },
    });
    expect(req.clientSession).toEqual({
      sessionId: SESSION_ID,
      customerId: CUSTOMER_ID,
      deviceId: DEVICE_ID,
      fingerprint: FINGERPRINT,
      appVersion: '1.2.0',
      ip: IP,
    });
    expect((req as { user?: unknown }).user).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('lets a locked or deleted customer through (the guard reads only the session row)', async () => {
    // Prisma giả chặn mọi model khác `clientSession`: guard chỉ đọc cờ `mustChangePassword` của
    // khách qua quan hệ của phiên, không đọc `locked` / `deletedAt`.
    const { guard } = setup(sessionRow());
    await expect(guard.canActivate(contextOf(request()))).resolves.toBe(true);
  });

  it.each([
    ['a missing Authorization header', { authorization: undefined }],
    ['a non-bearer Authorization header', { authorization: `Basic ${TOKEN}` }],
  ])('rejects %s with 401 SESSION_REVOKED without a lookup', async (_label, headers) => {
    const { guard, findUnique, warn } = setup(sessionRow());
    const req = request(headers);

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.SESSION_REVOKED);
    expect(err.message).toBe(ERROR_MESSAGES.SESSION_REVOKED);
    expect(err.details).toEqual({});
    expect(findUnique).not.toHaveBeenCalled();
    expect(req.clientSession).toBeUndefined();
    expect(logLine(warn)).toEqual({
      event: 'client_request_rejected',
      code: ErrorCode.SESSION_REVOKED,
      status: 401,
      method: 'POST',
      path: '/api/client/license/check',
      sessionId: null,
      customerId: null,
      ip: IP,
      fingerprint: FINGERPRINT,
      appVersion: '1.2.0',
    });
  });

  it('rejects an unknown token (or an admin access token) with 401 SESSION_REVOKED', async () => {
    const { guard, findUnique, warn } = setup(null);
    const req = request({ authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.sig' });

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.SESSION_REVOKED);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(logLine(warn)).toMatchObject({ sessionId: null, customerId: null });
  });

  it.each<[SessionEndReason, ErrorCode]>([
    ['DEVICE_REVOKED', ErrorCode.DEVICE_REVOKED],
    ['PASSWORD_RESET', ErrorCode.PASSWORD_RESET],
    ['KICKED_BY_NEW_LOGIN', ErrorCode.SESSION_REVOKED],
    ['LOGOUT', ErrorCode.SESSION_REVOKED],
    ['REVOKED_BY_ADMIN', ErrorCode.SESSION_REVOKED],
    ['ACCOUNT_DELETED', ErrorCode.SESSION_REVOKED],
  ])('rejects a session ended by %s with 401 %s', async (endReason, code) => {
    const { guard, warn } = setup(sessionRow({ endedAt: new Date(), endReason }));
    const req = request();

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(code);
    expect(err.details).toEqual({});
    expect(req.clientSession).toBeUndefined();
    expect(logLine(warn)).toMatchObject({
      code,
      status: 401,
      sessionId: SESSION_ID,
      customerId: CUSTOMER_ID,
      ip: IP,
      fingerprint: FINGERPRINT,
      appVersion: '1.2.0',
    });
  });

  it('answers 401 for an ended session even when the headers are invalid', async () => {
    const { guard } = setup(sessionRow({ endedAt: new Date(), endReason: 'PASSWORD_RESET' }));
    const req = request({ 'x-device-fingerprint': undefined, 'x-app-version': 'v1' });

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.PASSWORD_RESET);
  });

  it('rejects an open session on a revoked device with 401 DEVICE_REVOKED', async () => {
    const { guard, warn } = setup(
      sessionRow({ device: { fingerprintHash: FINGERPRINT, revokedAt: new Date() } }),
    );

    const err = await errorOf(guard.canActivate(contextOf(request())));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.DEVICE_REVOKED);
    expect(logLine(warn)).toMatchObject({ code: ErrorCode.DEVICE_REVOKED, sessionId: SESSION_ID });
  });

  it.each([
    ['missing', undefined],
    ['uppercase', FINGERPRINT.toUpperCase()],
    ['63 characters', FINGERPRINT.slice(1)],
    ['not hex', 'z'.repeat(64)],
  ])('rejects a %s fingerprint header with 400 on X-Device-Fingerprint', async (_l, value) => {
    const { guard, warn } = setup(sessionRow());
    const req = request({ 'x-device-fingerprint': value });

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(err.details).toEqual({
      fields: [{ field: 'X-Device-Fingerprint', message: expect.any(String) }],
    });
    expect(req.clientSession).toBeUndefined();
    expect(logLine(warn)).toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
      status: 400,
      sessionId: SESSION_ID,
      customerId: CUSTOMER_ID,
      fingerprint: value ?? null,
    });
  });

  it.each([
    ['missing', undefined],
    ['not semver', '1.2'],
    ['prefixed with v', 'v1.2.0'],
  ])('rejects a %s X-App-Version with 400 on X-App-Version', async (_l, value) => {
    const { guard, warn } = setup(sessionRow());

    const err = await errorOf(guard.canActivate(contextOf(request({ 'x-app-version': value }))));

    expect(err.getStatus()).toBe(400);
    expect(err.details).toEqual({
      fields: [{ field: 'X-App-Version', message: expect.any(String) }],
    });
    expect(logLine(warn)).toMatchObject({ appVersion: value ?? null });
  });

  it('lists both headers when both are invalid', async () => {
    const { guard } = setup(sessionRow());
    const req = request({ 'x-device-fingerprint': 'abc', 'x-app-version': 'latest' });

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(400);
    expect((err.details as { fields: { field: string }[] }).fields.map((f) => f.field)).toEqual([
      'X-Device-Fingerprint',
      'X-App-Version',
    ]);
  });

  it('rejects a valid fingerprint of another device with 401 SESSION_REVOKED', async () => {
    const { guard, warn } = setup(sessionRow());
    const req = request({ 'x-device-fingerprint': OTHER_FINGERPRINT });

    const err = await errorOf(guard.canActivate(contextOf(req)));

    expect(err.getStatus()).toBe(401);
    expect(err.code).toBe(ErrorCode.SESSION_REVOKED);
    expect(req.clientSession).toBeUndefined();
    expect(logLine(warn)).toMatchObject({
      code: ErrorCode.SESSION_REVOKED,
      sessionId: SESSION_ID,
      customerId: CUSTOMER_ID,
      fingerprint: OTHER_FINGERPRINT,
    });
  });

  it('logs raw header values cut to 200 characters', async () => {
    const { guard, warn } = setup(sessionRow());
    const long = 'x'.repeat(500);
    const req = request({ 'x-device-fingerprint': long, 'x-app-version': long });

    await errorOf(guard.canActivate(contextOf(req)));

    const fields = logLine(warn);
    expect(fields.fingerprint).toBe('x'.repeat(CLIENT_LOG_HEADER_MAX_LENGTH));
    expect(fields.appVersion).toBe('x'.repeat(CLIENT_LOG_HEADER_MAX_LENGTH));
  });

  describe('must change password (Story 3.2 TCCN 13)', () => {
    const mustChange = { customer: { mustChangePassword: true } };

    it.each(['/api/client/license/check', '/api/client/license/heartbeat'])(
      'rejects %s with 403 MUST_CHANGE_PASSWORD and logs it',
      async (path) => {
        const { guard, warn } = setup(sessionRow(mustChange));
        const req = { ...request(), path } as ClientRequest;

        const err = await errorOf(guard.canActivate(contextOf(req)));

        expect(err.getStatus()).toBe(403);
        expect(err.code).toBe(ErrorCode.MUST_CHANGE_PASSWORD);
        expect(err.message).toBe(ERROR_MESSAGES.MUST_CHANGE_PASSWORD);
        expect(err.details).toEqual({});
        expect(req.clientSession).toBeUndefined();
        expect(logLine(warn)).toEqual({
          event: 'client_request_rejected',
          code: ErrorCode.MUST_CHANGE_PASSWORD,
          status: 403,
          method: 'POST',
          path,
          sessionId: SESSION_ID,
          customerId: CUSTOMER_ID,
          ip: IP,
          fingerprint: FINGERPRINT,
          appVersion: '1.2.0',
        });
      },
    );

    it.each<[string, Partial<SessionRow>, Record<string, string | undefined>, number, ErrorCode]>([
      [
        'an ended session',
        { endedAt: new Date(), endReason: 'PASSWORD_RESET' },
        {},
        401,
        ErrorCode.PASSWORD_RESET,
      ],
      [
        'a revoked device',
        { device: { fingerprintHash: FINGERPRINT, revokedAt: new Date() } },
        {},
        401,
        ErrorCode.DEVICE_REVOKED,
      ],
      ['an invalid header', {}, { 'x-app-version': 'v1' }, 400, ErrorCode.VALIDATION_ERROR],
      [
        'another fingerprint',
        {},
        { 'x-device-fingerprint': OTHER_FINGERPRINT },
        401,
        ErrorCode.SESSION_REVOKED,
      ],
    ])('answers %s first (%i %s)', async (_label, overrides, headers, status, code) => {
      const { guard, warn } = setup(sessionRow({ ...mustChange, ...overrides }));

      const err = await errorOf(guard.canActivate(contextOf(request(headers))));

      expect(err.getStatus()).toBe(status);
      expect(err.code).toBe(code);
      expect(logLine(warn)).toMatchObject({ code, status });
    });

    it('lets the session through when the flag is false', async () => {
      const { guard, warn } = setup(sessionRow({ customer: { mustChangePassword: false } }));
      const req = request();

      await expect(guard.canActivate(contextOf(req))).resolves.toBe(true);

      expect(req.clientSession?.sessionId).toBe(SESSION_ID);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('@AllowClientMustChangePassword() (Story 3.6)', () => {
    const mustChange = { customer: { mustChangePassword: true } };

    it('lets a forced customer through on a method with the decorator, without a log', async () => {
      const { guard, warn, getAllAndOverride } = setup(sessionRow(mustChange));
      const req = { ...request(), path: '/api/client/auth/change-password' } as ClientRequest;
      const route: Route = {
        handler: ClientAuthLikeController.prototype.changePassword,
        cls: ClientAuthLikeController,
      };

      await expect(guard.canActivate(contextOf(req, route))).resolves.toBe(true);

      expect(req.clientSession).toEqual({
        sessionId: SESSION_ID,
        customerId: CUSTOMER_ID,
        deviceId: DEVICE_ID,
        fingerprint: FINGERPRINT,
        appVersion: '1.2.0',
        ip: IP,
      });
      expect((req as { user?: unknown }).user).toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
      expect(getAllAndOverride).toHaveBeenCalledWith('allowClientMustChangePassword', [
        route.handler,
        route.cls,
      ]);
    });

    it('lets a forced customer through when the decorator is on the class', async () => {
      const { guard, warn } = setup(sessionRow(mustChange));
      const req = request();
      const route: Route = {
        handler: AllowedClassController.prototype.logout,
        cls: AllowedClassController,
      };

      await expect(guard.canActivate(contextOf(req, route))).resolves.toBe(true);

      expect(req.clientSession?.sessionId).toBe(SESSION_ID);
      expect(warn).not.toHaveBeenCalled();
    });

    it('still rejects another method of the same controller with 403 MUST_CHANGE_PASSWORD', async () => {
      const { guard, warn } = setup(sessionRow(mustChange));
      const req = request();
      const route: Route = {
        handler: ClientAuthLikeController.prototype.check,
        cls: ClientAuthLikeController,
      };

      const err = await errorOf(guard.canActivate(contextOf(req, route)));

      expect(err.getStatus()).toBe(403);
      expect(err.code).toBe(ErrorCode.MUST_CHANGE_PASSWORD);
      expect(req.clientSession).toBeUndefined();
      expect(logLine(warn)).toMatchObject({ code: ErrorCode.MUST_CHANGE_PASSWORD, status: 403 });
    });

    it('ignores the web admin decorator key', async () => {
      // Metadata `allowMustChangePassword` của `@AllowMustChangePassword()` không mở Client API.
      const { guard } = setup(sessionRow(mustChange));
      class AdminLike {
        me(): void {}
      }
      Reflect.defineMetadata('allowMustChangePassword', true, AdminLike.prototype.me);

      const err = await errorOf(
        guard.canActivate(
          contextOf(request(), { handler: AdminLike.prototype.me, cls: AdminLike }),
        ),
      );

      expect(err.code).toBe(ErrorCode.MUST_CHANGE_PASSWORD);
    });

    it.each<[string, Partial<SessionRow>, Record<string, string | undefined>, number, ErrorCode]>([
      [
        'an ended session',
        { endedAt: new Date(), endReason: 'LOGOUT' },
        {},
        401,
        ErrorCode.SESSION_REVOKED,
      ],
      [
        'a revoked device',
        { device: { fingerprintHash: FINGERPRINT, revokedAt: new Date() } },
        {},
        401,
        ErrorCode.DEVICE_REVOKED,
      ],
      ['an invalid header', {}, { 'x-app-version': 'v1' }, 400, ErrorCode.VALIDATION_ERROR],
      [
        'another fingerprint',
        {},
        { 'x-device-fingerprint': OTHER_FINGERPRINT },
        401,
        ErrorCode.SESSION_REVOKED,
      ],
    ])('still answers %s on an allowed route', async (_l, overrides, headers, status, code) => {
      const { guard } = setup(sessionRow({ ...mustChange, ...overrides }));
      const route: Route = {
        handler: ClientAuthLikeController.prototype.changePassword,
        cls: ClientAuthLikeController,
      };

      const err = await errorOf(guard.canActivate(contextOf(request(headers), route)));

      expect(err.getStatus()).toBe(status);
      expect(err.code).toBe(code);
    });

    it('does not read route metadata when the flag is false', async () => {
      const { guard, getAllAndOverride } = setup(sessionRow());
      const req = request();

      await expect(guard.canActivate(contextWithoutMetadata(req))).resolves.toBe(true);

      expect(getAllAndOverride).not.toHaveBeenCalled();
      expect(req.clientSession?.sessionId).toBe(SESSION_ID);
    });
  });
});
