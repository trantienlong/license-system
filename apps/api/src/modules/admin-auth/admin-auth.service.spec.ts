import { AuditAction, AuditEntityType, ErrorCode } from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import type { AccessTokenService } from '../../common/auth/access-token.service';
import type { AdminUserCache } from '../../common/auth/admin-user.cache';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import { AdminAuthService } from './admin-auth.service';
import { LoginAttemptsService } from './login-attempts.service';
import type { RefreshTokensService } from './refresh-tokens.service';

const USER_ID = '6f1c0000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '6f1c0000-0000-4000-8000-000000000002';
const FAMILY_ID = '7a2d0000-0000-4000-8000-000000000001';
const CURRENT = 'mat-khau-cu-123';
const NEXT = 'mat-khau-moi-456';
const NOW = new Date('2026-12-14T03:00:00.000Z');

let currentHash: string;

beforeAll(async () => {
  currentHash = await hashPassword(CURRENT);
});

/** Service với Prisma, refresh token, nhật ký và cache giả. `steps` ghi thứ tự các bước. */
function setup({ updatedCount = 1 }: { updatedCount?: number } = {}) {
  const steps: string[] = [];
  const tx = {
    $executeRaw: jest.fn(() => {
      steps.push('lock');
      return Promise.resolve(1);
    }),
    adminUser: {
      updateMany: jest.fn(() => {
        steps.push('update');
        return Promise.resolve({ count: updatedCount });
      }),
    },
    passwordResetToken: {
      updateMany: jest.fn(() => {
        steps.push('invalidate-reset');
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  const prisma = {
    adminUser: {
      findUnique: jest.fn().mockResolvedValue({
        id: USER_ID,
        username: 'an',
        fullName: 'Trần Văn An',
        role: 'STAFF',
        mustChangePassword: true,
        passwordHash: currentHash,
      }),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const refreshTokens = {
    findByToken: jest.fn().mockResolvedValue({ adminUserId: USER_ID, familyId: FAMILY_ID }),
    revokeUserTokensIn: jest.fn(() => {
      steps.push('revoke');
      return Promise.resolve(1);
    }),
  };
  const audit = {
    log: jest.fn(() => {
      steps.push('audit');
      return Promise.resolve();
    }),
  };
  const users = {
    invalidate: jest.fn(() => {
      steps.push('invalidate');
    }),
  };
  const service = new AdminAuthService(
    prisma as unknown as PrismaService,
    {} as AccessTokenService,
    refreshTokens as unknown as RefreshTokensService,
    {} as LoginAttemptsService,
    audit as unknown as AuditService,
    users as unknown as AdminUserCache,
    { now: () => NOW },
  );
  return { service, prisma, tx, refreshTokens, audit, users, steps };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }
  throw new Error('changePassword did not throw');
}

describe('AdminAuthService.changePassword', () => {
  it('locks, updates only the hash it verified, revokes other families, audits, then clears the cache', async () => {
    const { service, prisma, tx, refreshTokens, audit, steps } = setup();

    const me = await service.changePassword(
      USER_ID,
      { currentPassword: CURRENT, newPassword: NEXT },
      'raw-cookie-token',
    );

    expect(me).toStrictEqual({
      id: USER_ID,
      username: 'an',
      fullName: 'Trần Văn An',
      role: 'STAFF',
      mustChangePassword: false,
    });
    expect(steps).toEqual(['lock', 'update', 'revoke', 'invalidate-reset', 'audit', 'invalidate']);
    // Link đặt lại chưa dùng bị vô hiệu cùng transaction (Story 7.2).
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { adminUserId: USER_ID, usedAt: null },
      data: { usedAt: NOW },
    });
    expect(prisma.adminUser.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: USER_ID } }),
    );

    const [[update]] = tx.adminUser.updateMany.mock.calls as unknown as [
      [{ where: object; data: { passwordHash: string; mustChangePassword: boolean } }],
    ];
    expect(update.where).toEqual({ id: USER_ID, passwordHash: currentHash });
    expect(update.data.mustChangePassword).toBe(false);
    await expect(verifyPassword(update.data.passwordHash, NEXT)).resolves.toBe(true);

    expect(refreshTokens.findByToken).toHaveBeenCalledWith('raw-cookie-token');
    expect(refreshTokens.revokeUserTokensIn).toHaveBeenCalledWith(tx, USER_ID, FAMILY_ID);
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.PASSWORD_CHANGE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: USER_ID,
        before: { mustChangePassword: true },
        after: { mustChangePassword: false },
      },
      tx,
    );
  });

  it('answers 409 CONFLICT when the hash changed before the lock (updateMany count 0), changing nothing else', async () => {
    const { service, refreshTokens, audit, users, steps } = setup({ updatedCount: 0 });

    const err = await errorOf(
      service.changePassword(USER_ID, { currentPassword: CURRENT, newPassword: NEXT }, undefined),
    );

    expect(err.getStatus()).toBe(409);
    expect(err.code).toBe(ErrorCode.CONFLICT);
    expect(steps).toEqual(['lock', 'update']);
    expect(refreshTokens.revokeUserTokensIn).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(users.invalidate).not.toHaveBeenCalled();
  });

  it('answers 400 INVALID_CURRENT_PASSWORD for a wrong current password, without a transaction', async () => {
    const { service, prisma, users } = setup();

    const err = await errorOf(
      service.changePassword(USER_ID, { currentPassword: 'sai-roi-123', newPassword: NEXT }, 'x'),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.INVALID_CURRENT_PASSWORD);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(users.invalidate).not.toHaveBeenCalled();
  });

  it('revokes every family when there is no cookie, without looking it up', async () => {
    const { service, tx, refreshTokens } = setup();

    await service.changePassword(
      USER_ID,
      { currentPassword: CURRENT, newPassword: NEXT },
      undefined,
    );

    expect(refreshTokens.findByToken).not.toHaveBeenCalled();
    expect(refreshTokens.revokeUserTokensIn).toHaveBeenCalledWith(tx, USER_ID, null);
  });

  it.each([
    ['an unknown token', null],
    ['a token of another user', { adminUserId: OTHER_USER_ID, familyId: FAMILY_ID }],
  ])('revokes every family when the cookie holds %s', async (_name, found) => {
    const { service, tx, refreshTokens } = setup();
    refreshTokens.findByToken.mockResolvedValue(found);

    await service.changePassword(USER_ID, { currentPassword: CURRENT, newPassword: NEXT }, 'x');

    expect(refreshTokens.revokeUserTokensIn).toHaveBeenCalledWith(tx, USER_ID, null);
  });
});

/** Service cho `login` với `LoginAttemptsService` thật, Prisma và refresh token giả. */
function loginSetup(
  current: { passwordHash: string; isActive: boolean; deletedAt: Date | null } | null = {
    passwordHash: currentHash,
    isActive: true,
    deletedAt: null,
  },
) {
  const steps: string[] = [];
  const user = { id: USER_ID, passwordHash: currentHash, isActive: true, deletedAt: null };
  const tx = {
    $executeRaw: jest.fn(() => {
      steps.push('lock');
      return Promise.resolve(1);
    }),
    adminUser: {
      findUnique: jest.fn(() => {
        steps.push('reread');
        return Promise.resolve(current);
      }),
    },
  };
  const prisma = {
    adminUser: { findFirst: jest.fn().mockResolvedValue(user) },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const refreshTokens = {
    issue: jest.fn((_id: string, _family: string, _meta: unknown, db: unknown) => {
      steps.push(db === tx ? 'issue-in-tx' : 'issue');
      return Promise.resolve('raw-refresh');
    }),
  };
  const attempts = new LoginAttemptsService({ now: () => NOW });
  const service = new AdminAuthService(
    prisma as unknown as PrismaService,
    { sign: () => 'access', ttlSeconds: 900 } as unknown as AccessTokenService,
    refreshTokens as unknown as RefreshTokensService,
    attempts,
    {} as AuditService,
    {} as AdminUserCache,
    { now: () => NOW },
  );
  service.onModuleInit();
  return { service, attempts, refreshTokens, steps };
}

const META = { ip: '203.0.113.7', userAgent: null };

describe('AdminAuthService.login (Story 7.2)', () => {
  it('issues the refresh token inside a transaction that locks the user and rereads it', async () => {
    const { service, steps } = loginSetup();

    await expect(service.login({ username: 'an', password: CURRENT }, META)).resolves.toEqual({
      accessToken: 'access',
      expiresIn: 900,
      refreshToken: 'raw-refresh',
    });
    expect(steps).toEqual(['lock', 'reread', 'issue-in-tx']);
  });

  it('never answers more than 5 × 401 for 10 parallel wrong logins, the rest 423, then locks', async () => {
    const { service } = loginSetup();

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.login({ username: 'an', password: 'sai' }, META)),
    );

    const statuses = results.map((result) =>
      result.status === 'rejected' ? (result.reason as AppException).getStatus() : 200,
    );
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 423)).toHaveLength(5);
    const right = await errorOf(service.login({ username: 'an', password: CURRENT }, META));
    expect(right.getStatus()).toBe(423);
    expect(right.code).toBe(ErrorCode.ACCOUNT_TEMP_LOCKED);
  });

  it.each([
    [
      'the hash changed after the check',
      { passwordHash: 'other', isActive: true, deletedAt: null },
      401,
      ErrorCode.INVALID_CREDENTIALS,
    ],
    ['the user is gone', null, 401, ErrorCode.INVALID_CREDENTIALS],
    [
      'the user was disabled after the check',
      { passwordHash: '', isActive: false, deletedAt: null },
      403,
      ErrorCode.ACCOUNT_DISABLED,
    ],
  ])(
    'answers %s with %i, without a token and without counting a failure',
    async (_name, current, status, code) => {
      const reread = current && { ...current, passwordHash: current.passwordHash || currentHash };
      const { service, attempts, refreshTokens } = loginSetup(reread);
      for (let i = 0; i < 4; i++) {
        attempts.registerFailure('an', META.ip);
      }

      const err = await errorOf(service.login({ username: 'an', password: CURRENT }, META));

      expect(err.getStatus()).toBe(status);
      expect(err.code).toBe(code);
      expect(refreshTokens.issue).not.toHaveBeenCalled();
      // Không đếm là lần sai: lượt sau vẫn được giữ chỗ (4 lần sai cũ, chưa khóa).
      expect(attempts.isLocked('an', META.ip)).toBe(false);
      expect(attempts.begin('an', META.ip)).toBe(true);
    },
  );
});
