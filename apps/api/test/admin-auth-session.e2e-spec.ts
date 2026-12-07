import { randomUUID } from 'node:crypto';
import { ERROR_MESSAGES } from '@license-system/shared';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import {
  RefreshTokensService,
  hashRefreshToken,
} from '../src/modules/admin-auth/refresh-tokens.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  LOGOUT_URL,
  ME_URL,
  REFRESH_URL,
  decodeJwt,
  expectRefreshCookieCleared,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { type CreateAdminUserInput, TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';

const ADMIN_ONLY_URL = '/api/test-probe/auth/admin-only';
const ANY_URL = '/api/test-probe/auth/any';
const MINUTE = 60_000;

const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const FORBIDDEN = {
  error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
};
const ACCOUNT_DISABLED = {
  error: { code: 'ACCOUNT_DISABLED', message: ERROR_MESSAGES.ACCOUNT_DISABLED, details: {} },
};

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function adminMeOf(user: AdminUser) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  };
}

describe('Admin session: me, logout, guards (e2e)', () => {
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let userCounter = 0;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Tạo user mới (tên duy nhất) và đăng nhập. */
  async function loginNewUser(input: Omit<CreateAdminUserInput, 'username'> = {}) {
    userCounter += 1;
    const user = await createAdminUser(prisma, { username: `user${userCounter}`, ...input });
    const res = await request(app.getHttpServer())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', `203.0.113.${userCounter}`)
      .send({ username: user.username, password: TEST_PASSWORD })
      .expect(200);
    return {
      user,
      accessToken: res.body.accessToken as string,
      refreshToken: refreshTokenFrom(res),
    };
  }

  const get = (url: string, authorization?: string) => {
    const req = request(app.getHttpServer()).get(url);
    return authorization === undefined ? req : req.set('Authorization', authorization);
  };
  const refresh = (token: string) =>
    request(app.getHttpServer()).post(REFRESH_URL).set('Cookie', refreshCookieHeader(token));
  const logout = (token?: string) => {
    const req = request(app.getHttpServer()).post(LOGOUT_URL);
    return token === undefined ? req : req.set('Cookie', refreshCookieHeader(token));
  };

  describe('GET /auth/me and POST /auth/logout', () => {
    it('returns exactly the five AdminMe fields, then logout revokes the token for refresh', async () => {
      const { user, accessToken, refreshToken } = await loginNewUser({
        fullName: 'Trần Thị Bình',
        mustChangePassword: true,
      });

      const me = await get(ME_URL, `Bearer ${accessToken}`).expect(200);
      expect(me.body).toStrictEqual({
        id: user.id,
        username: user.username,
        fullName: 'Trần Thị Bình',
        role: 'STAFF',
        mustChangePassword: true,
      });

      const out = await logout(refreshToken).expect(204);
      expect(out.text).toBe('');
      expectRefreshCookieCleared(out);
      const row = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(refreshToken) },
      });
      expect(row.revokedAt).toEqual(clock.now());

      // Ngay sau đó (trong 10 giây ân hạn) vẫn 401.
      const again = await refresh(refreshToken).expect(401, UNAUTHORIZED);
      expectRefreshCookieCleared(again);
    });

    it('revokes every token of the family, including ones rotated a moment ago', async () => {
      const { refreshToken: r1 } = await loginNewUser();
      const r2 = refreshTokenFrom(await refresh(r1).expect(200));
      const { familyId } = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(r2) },
      });

      await logout(r2).expect(204);

      const rows = await prisma.refreshToken.findMany({ where: { familyId } });
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.revokedAt).not.toBeNull();
      }
      await refresh(r1).expect(401);
      await refresh(r2).expect(401);
    });

    it('still clears the cookie when revoking fails with a server error', async () => {
      const { refreshToken } = await loginNewUser();
      const revoke = jest
        .spyOn(app.get(RefreshTokensService), 'revokeFamily')
        .mockRejectedValueOnce(new Error('DB tạm lỗi'));

      try {
        const res = await logout(refreshToken).expect(500);

        expect(res.body.error.code).toBe('INTERNAL_ERROR');
        expectRefreshCookieCleared(res);
      } finally {
        revoke.mockRestore();
      }
    });

    it('answers 204 and clears the cookie without a cookie or with an unknown token', async () => {
      for (const token of [undefined, 'khong-phai-token-that']) {
        const res = await logout(token).expect(204);
        expectRefreshCookieCleared(res);
      }
    });

    it('rejects GET /auth/me without a token', async () => {
      await get(ME_URL).expect(401, UNAUTHORIZED);
    });
  });

  describe('JwtAdminGuard', () => {
    it.each([
      ['a missing header', undefined],
      ['an empty header', ''],
      ['another scheme', 'Basic dXNlcjpwYXNz'],
      ['Bearer without a token', 'Bearer '],
      ['Bearer with two parts', 'Bearer a b'],
      ['a token that is not a JWT', 'Bearer khong-phai-jwt'],
    ])('rejects %s with 401 UNAUTHORIZED', async (_name, authorization) => {
      await get(ANY_URL, authorization).expect(401, UNAUTHORIZED);
    });

    it('rejects a token signed with another secret and an alg:none token', async () => {
      const { user, accessToken } = await loginNewUser();
      const { payload } = decodeJwt(accessToken);
      const otherSecret = new JwtService({ secret: 'another-secret-of-at-least-32-characters' });
      const forged = otherSecret.sign(payload);
      const unsigned = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(payload)}.`;

      await get(ANY_URL, `Bearer ${forged}`).expect(401, UNAUTHORIZED);
      await get(ANY_URL, `Bearer ${unsigned}`).expect(401, UNAUTHORIZED);
      // Token thật của cùng user vẫn dùng được (kể cả viết thường "bearer").
      await get(ANY_URL, `bearer ${accessToken}`).expect(200, adminMeOf(user));
    });

    it('rejects the access token once 15 minutes have passed on the clock', async () => {
      const { accessToken } = await loginNewUser();

      clock.advance(15 * MINUTE - 1_000);
      await get(ANY_URL, `Bearer ${accessToken}`).expect(200);
      clock.advance(1_000);
      await get(ANY_URL, `Bearer ${accessToken}`).expect(401, UNAUTHORIZED);
    });

    it('rejects a valid signature for a user that does not exist', async () => {
      const token = app.get(AccessTokenService).sign(randomUUID());

      await get(ANY_URL, `Bearer ${token}`).expect(401, UNAUTHORIZED);
    });

    it.each([
      { name: 'disabled', change: { isActive: false } },
      { name: 'soft-deleted', change: { deletedAt: new Date('2026-12-01T00:00:00Z') } },
    ])(
      'blocks a staff member $name in the DB once the 30-second cache expires',
      async ({ change }) => {
        const { user, accessToken } = await loginNewUser();
        await get(ANY_URL, `Bearer ${accessToken}`).expect(200);

        await prisma.adminUser.update({ where: { id: user.id }, data: change });

        // Trước khi cache hết hạn vẫn 200.
        await get(ANY_URL, `Bearer ${accessToken}`).expect(200);
        clock.advance(30_000 - 1);
        await get(ME_URL, `Bearer ${accessToken}`).expect(200);
        // Clock +30 s: đọc lại DB và chặn.
        clock.advance(1);
        await get(ANY_URL, `Bearer ${accessToken}`).expect(403, ACCOUNT_DISABLED);
        await get(ME_URL, `Bearer ${accessToken}`).expect(403, ACCOUNT_DISABLED);
      },
    );
  });

  describe('RolesGuard, @Roles and @CurrentUser', () => {
    it('answers 401 without a token, 403 for STAFF and 200 with the caller for ADMIN', async () => {
      const staff = await loginNewUser({ role: AdminRole.STAFF });
      const admin = await loginNewUser({ role: AdminRole.ADMIN, fullName: 'Quản trị viên' });

      await get(ADMIN_ONLY_URL).expect(401, UNAUTHORIZED);
      await get(ADMIN_ONLY_URL, `Bearer ${staff.accessToken}`).expect(403, FORBIDDEN);
      const ok = await get(ADMIN_ONLY_URL, `Bearer ${admin.accessToken}`).expect(200);
      expect(ok.body).toStrictEqual(adminMeOf(admin.user));
    });

    it('lets every signed-in role through a route without @Roles, returning the caller', async () => {
      const staff = await loginNewUser({ role: AdminRole.STAFF });
      const admin = await loginNewUser({ role: AdminRole.ADMIN });

      const staffRes = await get(ANY_URL, `Bearer ${staff.accessToken}`).expect(200);
      expect(staffRes.body).toStrictEqual(adminMeOf(staff.user));
      const adminRes = await get(ANY_URL, `Bearer ${admin.accessToken}`).expect(200);
      expect(adminRes.body).toStrictEqual(adminMeOf(admin.user));
    });
  });
});
