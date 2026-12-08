import { AuditAction, AuditEntityType, ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { verifyPassword } from '../src/common/auth/password';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { hashRefreshToken } from '../src/modules/admin-auth/refresh-tokens.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  CHANGE_PASSWORD_URL,
  LOGIN_URL,
  LOGOUT_URL,
  ME_URL,
  REFRESH_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { type CreateAdminUserInput, TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';

const AUDIT_LOGS_URL = '/api/admin/audit-logs';
const ANY_URL = '/api/test-probe/auth/any';
const ADMIN_ONLY_URL = '/api/test-probe/auth/admin-only';
const NEW_PASSWORD = 'mat-khau-moi-456';

const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const MUST_CHANGE_PASSWORD = {
  error: {
    code: 'MUST_CHANGE_PASSWORD',
    message: ERROR_MESSAGES.MUST_CHANGE_PASSWORD,
    details: {},
  },
};
const INVALID_CURRENT_PASSWORD = {
  error: {
    code: 'INVALID_CURRENT_PASSWORD',
    message: ERROR_MESSAGES.INVALID_CURRENT_PASSWORD,
    details: {},
  },
};

/** Một trình duyệt đã đăng nhập: access token (Bearer) và refresh token (cookie). */
interface Browser {
  accessToken: string;
  refreshToken: string;
}

interface TestUser {
  user: AdminUser;
  /** IP riêng của user (`X-Forwarded-For`), để lần đăng nhập sai không chạm khóa tạm của user khác. */
  ip: string;
}

function adminMeOf(user: AdminUser, mustChangePassword = user.mustChangePassword) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    mustChangePassword,
  };
}

describe('POST /api/admin/auth/change-password and MUST_CHANGE_PASSWORD (e2e)', () => {
  // Đồng hồ đứng yên: cache 30 giây của JwtAdminGuard không tự hết hạn trong file này.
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

  async function newUser(input: Omit<CreateAdminUserInput, 'username'> = {}): Promise<TestUser> {
    userCounter += 1;
    const user = await createAdminUser(prisma, { username: `user${userCounter}`, ...input });
    return { user, ip: `203.0.113.${userCounter}` };
  }

  const login = ({ user, ip }: TestUser, password: string) =>
    request(app.getHttpServer())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', ip)
      .send({ username: user.username, password });

  async function signIn(testUser: TestUser): Promise<Browser> {
    const res = await login(testUser, TEST_PASSWORD).expect(200);
    return { accessToken: res.body.accessToken as string, refreshToken: refreshTokenFrom(res) };
  }

  function changePassword(
    { ip }: TestUser,
    accessToken: string,
    body: object,
    refreshToken?: string,
  ) {
    const req = request(app.getHttpServer())
      .post(CHANGE_PASSWORD_URL)
      .set('X-Forwarded-For', ip)
      .set('User-Agent', 'e2e-browser')
      .set('Authorization', `Bearer ${accessToken}`);
    return (
      refreshToken === undefined ? req : req.set('Cookie', refreshCookieHeader(refreshToken))
    ).send(body);
  }

  const get = (url: string, accessToken: string) =>
    request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${accessToken}`);
  const refresh = (token: string) =>
    request(app.getHttpServer()).post(REFRESH_URL).set('Cookie', refreshCookieHeader(token));

  const familyOf = async (token: string) =>
    (
      await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(token) },
      })
    ).familyId;

  const passwordChangeLogs = (userId: string) =>
    prisma.auditLog.findMany({
      where: { action: AuditAction.PASSWORD_CHANGE, entityId: userId },
    });

  /** Trạng thái DB của user: hash, cờ, refresh token và số dòng nhật ký đổi mật khẩu. */
  async function snapshot(userId: string) {
    const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: userId } });
    const tokens = await prisma.refreshToken.findMany({
      where: { adminUserId: userId },
      select: { id: true, revokedAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const logs = await passwordChangeLogs(userId);
    return {
      passwordHash: row.passwordHash,
      mustChangePassword: row.mustChangePassword,
      tokens,
      logs: logs.length,
    };
  }

  describe('successful change', () => {
    it('keeps browser 1 signed in, revokes browser 2, swaps the password and writes one clean audit row', async () => {
      const testUser = await newUser({ mustChangePassword: true, fullName: 'Trần Thị Bình' });
      const { user } = testUser;
      const b1 = await signIn(testUser);
      const b2 = await signIn(testUser);

      const res = await changePassword(
        testUser,
        b1.accessToken,
        { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD },
        b1.refreshToken,
      ).expect(200);

      expect(res.body).toStrictEqual(adminMeOf(user, false));

      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.mustChangePassword).toBe(false);
      await expect(verifyPassword(row.passwordHash, NEW_PASSWORD)).resolves.toBe(true);
      await expect(verifyPassword(row.passwordHash, TEST_PASSWORD)).resolves.toBe(false);

      // Họ của trình duyệt 1 còn sống, họ của trình duyệt 2 bị thu hồi lúc đổi.
      const f1 = await familyOf(b1.refreshToken);
      const f2 = await familyOf(b2.refreshToken);
      const tokens = await prisma.refreshToken.findMany({ where: { adminUserId: user.id } });
      expect(tokens).toHaveLength(2);
      for (const token of tokens) {
        expect(token.revokedAt).toEqual(token.familyId === f1 ? null : clock.now());
      }
      expect(tokens.map((token) => token.familyId).sort()).toEqual([f1, f2].sort());

      await refresh(b2.refreshToken).expect(401, UNAUTHORIZED);
      await refresh(b1.refreshToken).expect(200);
      await get(ME_URL, b1.accessToken).expect(200, adminMeOf(user, false));

      await login(testUser, TEST_PASSWORD).expect(401);
      await login(testUser, NEW_PASSWORD).expect(200);

      const logs = await passwordChangeLogs(user.id);
      expect(logs).toHaveLength(1);
      const [log] = logs;
      expect(log).toMatchObject({
        action: AuditAction.PASSWORD_CHANGE,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: user.id,
        customerId: null,
        actorId: user.id,
        actorRole: AdminRole.STAFF,
        ip: testUser.ip,
        userAgent: 'e2e-browser',
      });
      expect(log?.before).toStrictEqual({ mustChangePassword: true });
      expect(log?.after).toStrictEqual({ mustChangePassword: false });
      const serialized = JSON.stringify(log, (_key, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
      );
      for (const secret of [TEST_PASSWORD, NEW_PASSWORD, 'passwordHash', row.passwordHash]) {
        expect(serialized).not.toContain(secret);
      }
    });

    it.each([
      ['no cookie', () => Promise.resolve(undefined as string | undefined)],
      ['an unknown cookie', () => Promise.resolve('khong-phai-token-that' as string | undefined)],
      [
        "another user's cookie",
        async () => (await signIn(await newUser())).refreshToken as string | undefined,
      ],
    ])('revokes every refresh token of the user with %s', async (_name, cookieOf) => {
      const testUser = await newUser({ mustChangePassword: true });
      const b1 = await signIn(testUser);
      const b2 = await signIn(testUser);
      const cookie = await cookieOf();
      const otherTokensBefore = await prisma.refreshToken.count({
        where: { adminUserId: { not: testUser.user.id }, revokedAt: null },
      });

      const res = await changePassword(
        testUser,
        b1.accessToken,
        { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD },
        cookie,
      ).expect(200);

      expect(res.body).toStrictEqual(adminMeOf(testUser.user, false));
      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: testUser.user.id } });
      expect(row.mustChangePassword).toBe(false);
      await expect(verifyPassword(row.passwordHash, NEW_PASSWORD)).resolves.toBe(true);
      await expect(verifyPassword(row.passwordHash, TEST_PASSWORD)).resolves.toBe(false);
      const tokens = await prisma.refreshToken.findMany({
        where: { adminUserId: testUser.user.id },
      });
      expect(tokens).toHaveLength(2);
      for (const token of tokens) {
        expect(token.revokedAt).toEqual(clock.now());
      }
      await refresh(b1.refreshToken).expect(401, UNAUTHORIZED);
      await refresh(b2.refreshToken).expect(401, UNAUTHORIZED);
      // Token của user khác không bị đụng tới.
      expect(
        await prisma.refreshToken.count({
          where: { adminUserId: { not: testUser.user.id }, revokedAt: null },
        }),
      ).toBe(otherTokensBefore);
      // Access token còn hạn của phiên hiện tại vẫn dùng được.
      await get(ME_URL, b1.accessToken).expect(200);

      await login(testUser, TEST_PASSWORD).expect(401);
      await login(testUser, NEW_PASSWORD).expect(200);
      expect(await passwordChangeLogs(testUser.user.id)).toHaveLength(1);
    });
  });

  describe('rejected changes leave everything as it was', () => {
    it('answers 400 INVALID_CURRENT_PASSWORD for a wrong current password', async () => {
      const testUser = await newUser({ mustChangePassword: true });
      const b1 = await signIn(testUser);
      await signIn(testUser);
      const before = await snapshot(testUser.user.id);

      await changePassword(
        testUser,
        b1.accessToken,
        { currentPassword: 'mat-khau-sai-999', newPassword: NEW_PASSWORD },
        b1.refreshToken,
      ).expect(400, INVALID_CURRENT_PASSWORD);

      expect(await snapshot(testUser.user.id)).toStrictEqual(before);
      expect(before.logs).toBe(0);
      expect(before.mustChangePassword).toBe(true);
    });

    it.each([
      [
        'a 7-character new password',
        { currentPassword: TEST_PASSWORD, newPassword: '1234567' },
        'Mật khẩu mới phải có ít nhất 8 ký tự.',
      ],
      [
        'a new password equal to the current one',
        { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD },
        'Mật khẩu mới phải khác mật khẩu hiện tại.',
      ],
    ])('answers 400 VALIDATION_ERROR on newPassword for %s', async (_name, body, message) => {
      const testUser = await newUser();
      const b1 = await signIn(testUser);
      await signIn(testUser);
      const before = await snapshot(testUser.user.id);

      const res = await changePassword(testUser, b1.accessToken, body, b1.refreshToken).expect(400);

      expect(res.body).toStrictEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: ERROR_MESSAGES.VALIDATION_ERROR,
          details: { fields: [{ field: 'newPassword', message }] },
        },
      });
      expect(await snapshot(testUser.user.id)).toStrictEqual(before);
    });

    it('answers 401 UNAUTHORIZED without a Bearer token, even with a refresh cookie', async () => {
      const testUser = await newUser();
      const b1 = await signIn(testUser);
      const before = await snapshot(testUser.user.id);
      const body = { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD };

      await request(app.getHttpServer())
        .post(CHANGE_PASSWORD_URL)
        .send(body)
        .expect(401, UNAUTHORIZED);
      await request(app.getHttpServer())
        .post(CHANGE_PASSWORD_URL)
        .set('Cookie', refreshCookieHeader(b1.refreshToken))
        .send({})
        .expect(401, UNAUTHORIZED);

      expect(await snapshot(testUser.user.id)).toStrictEqual(before);
    });
  });

  it('lets exactly one of two concurrent changes win', async () => {
    const testUser = await newUser();
    const b1 = await signIn(testUser);
    const passwords = ['mat-khau-moi-aaa', 'mat-khau-moi-bbb'] as const;

    const responses = await Promise.all(
      passwords.map((newPassword) =>
        changePassword(
          testUser,
          b1.accessToken,
          { currentPassword: TEST_PASSWORD, newPassword },
          b1.refreshToken,
        ),
      ),
    );

    const winners = responses.filter((res) => res.status === 200);
    expect(winners).toHaveLength(1);
    const loser = responses.find((res) => res.status !== 200);
    // 409 nếu bên thua đọc hash trước khi bên thắng commit, ngược lại 400.
    expect([
      [409, 'CONFLICT'],
      [400, 'INVALID_CURRENT_PASSWORD'],
    ]).toContainEqual([loser?.status, loser?.body.error.code]);

    const winnerPassword = passwords[responses.indexOf(winners[0]!)]!;
    const loserPassword = passwords.find((password) => password !== winnerPassword)!;
    const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: testUser.user.id } });
    await expect(verifyPassword(row.passwordHash, winnerPassword)).resolves.toBe(true);
    await expect(verifyPassword(row.passwordHash, loserPassword)).resolves.toBe(false);
    expect(await passwordChangeLogs(testUser.user.id)).toHaveLength(1);
  });

  describe('forced password change (mustChangePassword=true)', () => {
    it('blocks other endpoints with 403 MUST_CHANGE_PASSWORD, before the role check', async () => {
      const admin = await newUser({ role: AdminRole.ADMIN, mustChangePassword: true });
      const staff = await newUser({ role: AdminRole.STAFF, mustChangePassword: true });
      const adminSession = await signIn(admin);
      const staffSession = await signIn(staff);

      await get(AUDIT_LOGS_URL, adminSession.accessToken).expect(403, MUST_CHANGE_PASSWORD);
      await get(ANY_URL, adminSession.accessToken).expect(403, MUST_CHANGE_PASSWORD);
      await get(ANY_URL, staffSession.accessToken).expect(403, MUST_CHANGE_PASSWORD);
      // STAFF gọi route ADMIN: nhận MUST_CHANGE_PASSWORD, không phải FORBIDDEN.
      await get(ADMIN_ONLY_URL, staffSession.accessToken).expect(403, MUST_CHANGE_PASSWORD);
    });

    it('still allows me, refresh and logout', async () => {
      const testUser = await newUser({ mustChangePassword: true });
      const session = await signIn(testUser);

      await get(ME_URL, session.accessToken).expect(200, adminMeOf(testUser.user, true));
      const refreshed = await refresh(session.refreshToken).expect(200);
      const next = refreshTokenFrom(refreshed);
      await get(ME_URL, refreshed.body.accessToken as string).expect(200);
      await request(app.getHttpServer())
        .post(LOGOUT_URL)
        .set('Cookie', refreshCookieHeader(next))
        .expect(204);
    });

    it('unblocks the same access token right after the change, without waiting for the cache', async () => {
      const admin = await newUser({ role: AdminRole.ADMIN, mustChangePassword: true });
      const session = await signIn(admin);
      // Guard đọc user (cờ bật) vào cache 30 giây.
      await get(AUDIT_LOGS_URL, session.accessToken).expect(403, MUST_CHANGE_PASSWORD);

      await changePassword(
        admin,
        session.accessToken,
        { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD },
        session.refreshToken,
      ).expect(200, adminMeOf(admin.user, false));

      // Đồng hồ không chạy: 200 nghĩa là cache đã bị xóa khi đổi mật khẩu.
      await get(AUDIT_LOGS_URL, session.accessToken).expect(200);
      await get(ANY_URL, session.accessToken).expect(200, adminMeOf(admin.user, false));
      await get(ME_URL, session.accessToken).expect(200, adminMeOf(admin.user, false));
    });
  });
});
