import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import type { AccessTokenService } from './access-token.service';
import type { AdminUserCache, CachedAdminUser } from './admin-user.cache';
import { AllowMustChangePassword } from './allow-must-change-password.decorator';
import { JwtAdminGuard } from './jwt-admin.guard';

const ID = '6f1c0000-0000-4000-8000-000000000001';

class OpenController {
  blocked(): void {}

  @AllowMustChangePassword()
  allowed(): void {}
}

@AllowMustChangePassword()
class AllowedController {
  inherited(): void {}
}

function user(overrides: Partial<CachedAdminUser> = {}): CachedAdminUser {
  return {
    id: ID,
    username: 'an',
    fullName: 'Trần Văn An',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    deletedAt: null,
    ...overrides,
  };
}

function setup(cached: CachedAdminUser) {
  const accessTokens = {
    verify: () => ({ sub: ID, iat: 0, exp: 1 }),
  } as unknown as AccessTokenService;
  const users = { get: () => Promise.resolve(cached) } as unknown as AdminUserCache;
  return new JwtAdminGuard(accessTokens, users, new Reflector());
}

function context(cls: object, handler: string) {
  const prototype = (cls as { prototype: Record<string, unknown> }).prototype;
  const req: Record<string, unknown> = { headers: { authorization: 'Bearer token' } };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => prototype[handler],
    getClass: () => cls,
  } as unknown as ExecutionContext;
  return { ctx, req };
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

describe('JwtAdminGuard and @AllowMustChangePassword', () => {
  it('blocks a user who must change the password with 403 MUST_CHANGE_PASSWORD', async () => {
    const guard = setup(user({ mustChangePassword: true }));
    const { ctx, req } = context(OpenController, 'blocked');

    const err = await errorOf(guard.canActivate(ctx));

    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe(ErrorCode.MUST_CHANGE_PASSWORD);
    expect(req.user).toBeUndefined();
  });

  it.each([
    ['the method', OpenController, 'allowed'],
    ['the class', AllowedController, 'inherited'],
  ])(
    'lets the user through when @AllowMustChangePassword is on %s',
    async (_name, cls, handler) => {
      const guard = setup(user({ mustChangePassword: true }));
      const { ctx, req } = context(cls, handler);

      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(req.user).toMatchObject({ id: ID, mustChangePassword: true });
    },
  );

  it('lets a user without the flag through a route without the decorator', async () => {
    const guard = setup(user());
    const { ctx } = context(OpenController, 'blocked');

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('answers ACCOUNT_DISABLED before MUST_CHANGE_PASSWORD for a disabled account', async () => {
    const guard = setup(user({ mustChangePassword: true, isActive: false }));

    for (const [cls, handler] of [
      [OpenController, 'blocked'],
      [OpenController, 'allowed'],
    ] as const) {
      const err = await errorOf(guard.canActivate(context(cls, handler).ctx));
      expect(err.code).toBe(ErrorCode.ACCOUNT_DISABLED);
    }
  });
});
