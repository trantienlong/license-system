import { ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response, type Test } from 'supertest';
import { runCli } from '../src/cli/run-cli';
import { AdminRole } from '../src/generated/prisma/client';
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
  cookieAttributes,
  expectRefreshCookieCleared,
  refreshCookieHeader,
  refreshSetCookie,
  refreshTokenFrom,
} from './support/admin-auth';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { CaptureStream, type LogLine } from './support/capture-stream';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';

const DAY = 24 * 60 * 60_000;
const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const ACCOUNT_DISABLED = {
  error: { code: 'ACCOUNT_DISABLED', message: ERROR_MESSAGES.ACCOUNT_DISABLED, details: {} },
};

describe('Admin refresh token rotation (e2e)', () => {
  const clock = new FakeClock();
  const logs = new CaptureStream();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let userCounter = 0;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này cần đọc log warn và log request.
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'info';
    try {
      app = await createTestApp({ clock, logDestination: logs });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Tạo user mới và đăng nhập. Trả user, access token và refresh token R1. */
  async function loginNewUser(extra: { role?: AdminRole } = {}) {
    userCounter += 1;
    const user = await createAdminUser(prisma, { username: `nv${userCounter}`, ...extra });
    const res = await request(app.getHttpServer())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', `192.0.2.${userCounter}`)
      .send({ username: user.username, password: TEST_PASSWORD })
      .expect(200);
    return { user, accessToken: res.body.accessToken as string, r1: refreshTokenFrom(res) };
  }

  const refresh = (token?: string) => {
    const req = request(app.getHttpServer()).post(REFRESH_URL);
    return token === undefined ? req : req.set('Cookie', refreshCookieHeader(token));
  };

  const logout = (token: string) =>
    request(app.getHttpServer()).post(LOGOUT_URL).set('Cookie', refreshCookieHeader(token));

  const tokenRow = (token: string) =>
    prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: hashRefreshToken(token) } });

  const familyRows = (familyId: string) =>
    prisma.refreshToken.findMany({ where: { familyId }, orderBy: { createdAt: 'asc' } });

  function expectNoSecretsInLogs(tokens: string[]): void {
    const raw = logs.rawLines().join('\n');
    for (const token of tokens) {
      expect(raw).not.toContain(token);
      expect(raw).not.toContain(hashRefreshToken(token));
    }
  }

  const warnLines = (familyId: string): LogLine[] =>
    logs.lines().filter((line) => line.level === 40 && line.familyId === familyId);

  it('rotates R1 into R2 of the same family and revokes R1', async () => {
    const { user, r1 } = await loginNewUser();
    const r1Row = await tokenRow(r1);

    const res = await refresh(r1).expect(200);

    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn']);
    expect(res.body.expiresIn).toBe(900);
    const r2 = refreshTokenFrom(res);
    expect(r2).not.toBe(r1);
    expect(cookieAttributes(refreshSetCookie(res)!)).toMatchObject({
      'max-age': '604800',
      path: '/api/admin/auth',
      httponly: true,
      secure: true,
      samesite: 'Strict',
    });

    await expect(tokenRow(r1)).resolves.toMatchObject({ revokedAt: clock.now() });
    await expect(tokenRow(r2)).resolves.toMatchObject({
      adminUserId: user.id,
      familyId: r1Row.familyId,
      revokedAt: null,
      expiresAt: new Date(clock.now().getTime() + 7 * DAY),
    });

    await request(app.getHttpServer())
      .get(ME_URL)
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);
    expectNoSecretsInLogs([r1, r2]);
  });

  it('revokes the whole family and logs a warning when R1 is reused 10 001 ms after rotation', async () => {
    const { user, r1 } = await loginNewUser();
    const { familyId } = await tokenRow(r1);
    const r2 = refreshTokenFrom(await refresh(r1).expect(200));

    clock.advance(10_001);
    const reused = await refresh(r1).expect(401);

    expect(reused.body).toEqual(UNAUTHORIZED);
    expectRefreshCookieCleared(reused);
    const rows = await familyRows(familyId);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.revokedAt).not.toBeNull();
    }
    await expect(tokenRow(r2)).resolves.toMatchObject({ revokedAt: clock.now() });

    const r2Res = await refresh(r2).expect(401, UNAUTHORIZED);
    expectRefreshCookieCleared(r2Res);

    expect(warnLines(familyId)).toEqual([
      expect.objectContaining({ adminUserId: user.id, familyId, context: 'RefreshTokensService' }),
      expect.objectContaining({ adminUserId: user.id, familyId }),
    ]);
    expectNoSecretsInLogs([r1, r2]);
  });

  it('accepts R1 again 9 s after rotation (grace), issuing a token of the same family and keeping R2 valid', async () => {
    const { r1 } = await loginNewUser();
    const { familyId } = await tokenRow(r1);
    const r2 = refreshTokenFrom(await refresh(r1).expect(200));

    clock.advance(9_000);
    const again = await refresh(r1).expect(200);

    const r3 = refreshTokenFrom(again);
    expect(r3).not.toBe(r2);
    await expect(tokenRow(r3)).resolves.toMatchObject({ familyId, revokedAt: null });
    await expect(tokenRow(r2)).resolves.toMatchObject({ revokedAt: null });

    const r4 = refreshTokenFrom(await refresh(r2).expect(200));
    await expect(tokenRow(r4)).resolves.toMatchObject({ familyId, revokedAt: null });
    await expect(tokenRow(r3)).resolves.toMatchObject({ revokedAt: null });
    expect(warnLines(familyId)).toEqual([]);
  });

  it('still accepts R1 exactly 10 000 ms after rotation', async () => {
    const { r1 } = await loginNewUser();
    await refresh(r1).expect(200);

    clock.advance(10_000);

    await refresh(r1).expect(200);
  });

  it('serves two concurrent refreshes with the same R1 without revoking the family', async () => {
    for (let round = 0; round < 5; round++) {
      const { r1 } = await loginNewUser();
      const { familyId } = await tokenRow(r1);

      const [a, b] = await Promise.all([refresh(r1), refresh(r1)]);

      expect([a.status, b.status]).toEqual([200, 200]);
      const ta = refreshTokenFrom(a);
      const tb = refreshTokenFrom(b);
      expect(ta).not.toBe(tb);
      const rows = await familyRows(familyId);
      expect(rows).toHaveLength(3);
      expect(
        rows
          .filter((row) => row.revokedAt === null)
          .map((row) => row.tokenHash)
          .sort(),
      ).toEqual([hashRefreshToken(ta), hashRefreshToken(tb)].sort());
      expect(warnLines(familyId)).toEqual([]);
      await refresh(ta).expect(200);
      await refresh(tb).expect(200);
    }
  });

  it.each([
    { name: 'no cookie', cookie: undefined },
    { name: 'an empty cookie', cookie: '' },
    { name: 'an unknown token', cookie: 'khong-phai-token-that' },
  ])('rejects $name with 401 and clears the cookie', async ({ cookie }) => {
    const res = await refresh(cookie).expect(401);

    expect(res.body).toEqual(UNAUTHORIZED);
    expectRefreshCookieCleared(res);
  });

  it('rejects an expired token (clock +7 days) without revoking its family', async () => {
    const { r1 } = await loginNewUser();
    const r2 = refreshTokenFrom(await refresh(r1).expect(200));
    const { familyId } = await tokenRow(r2);

    clock.advance(7 * DAY);
    const res = await refresh(r2).expect(401, UNAUTHORIZED);

    expectRefreshCookieCleared(res);
    await expect(tokenRow(r2)).resolves.toMatchObject({ revokedAt: null });
    expect(warnLines(familyId)).toEqual([]);
  });

  it.each([
    { name: 'disabled', change: { isActive: false } },
    { name: 'soft-deleted', change: { deletedAt: new Date('2026-12-01T00:00:00Z') } },
  ])(
    'returns 403 ACCOUNT_DISABLED and revokes the family when the user is $name',
    async ({ change }) => {
      const { user, r1 } = await loginNewUser();
      const { familyId } = await tokenRow(r1);
      await prisma.adminUser.update({ where: { id: user.id }, data: change });

      const res = await refresh(r1).expect(403);

      expect(res.body).toEqual(ACCOUNT_DISABLED);
      expectRefreshCookieCleared(res);
      for (const row of await familyRows(familyId)) {
        expect(row.revokedAt).not.toBeNull();
      }
    },
  );

  it('returns 403 ACCOUNT_DISABLED in the grace window too, revoking the family', async () => {
    const { user, r1 } = await loginNewUser();
    const { familyId } = await tokenRow(r1);
    const r2 = refreshTokenFrom(await refresh(r1).expect(200));
    await prisma.adminUser.update({ where: { id: user.id }, data: { isActive: false } });

    clock.advance(1_000);
    await refresh(r1).expect(403, ACCOUNT_DISABLED);

    await expect(tokenRow(r2)).resolves.toMatchObject({ revokedAt: clock.now() });
    await refresh(r2).expect(401);
    expect(await familyRows(familyId)).toHaveLength(2);
  });

  it('rejects tokens revoked by `cli reset-admin-password` with 401', async () => {
    const { user, r1 } = await loginNewUser({ role: AdminRole.ADMIN });
    const out = { log: jest.fn(), error: jest.fn() };

    expect(await runCli(['reset-admin-password', user.username], { prisma, env: {}, out })).toBe(0);

    await refresh(r1).expect(401, UNAUTHORIZED);
  });

  describe('concurrent writes of one user are serialised (advisory lock per user)', () => {
    const ROUNDS = 5;
    /** Độ trễ thêm vào bước tạo token mới, nằm giữa bước thu hồi và commit của transaction xoay. */
    const ISSUE_DELAY_MS = 100;
    /** Request ghi thứ hai bắt đầu sau ngần này, khi transaction xoay đang ở trong khe trên. */
    const STAGGER_MS = 30;

    /**
     * Chạy song song (`Promise.all`) một request xoay token và một request ghi khác lên cùng họ.
     * Request xoay chạy trước, bước tạo token mới của nó chậm đi `ISSUE_DELAY_MS`; request kia bắt
     * đầu sau `STAGGER_MS`, rơi đúng vào khe giữa bước thu hồi và commit. Thiếu khóa theo user thì
     * `UPDATE … WHERE familyId` của request kia không thấy token mới và để nó sống sót; có khóa thì
     * request kia chờ tới khi transaction xoay commit.
     */
    async function race(
      rotating: () => Test,
      competing: () => Test,
    ): Promise<[Response, Response]> {
      const service = app.get(RefreshTokensService);
      const issue = service.issue.bind(service);
      const spy = jest.spyOn(service, 'issue').mockImplementation(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, ISSUE_DELAY_MS));
        return issue(...args);
      });
      try {
        return await Promise.all([
          rotating(),
          new Promise((resolve) => setTimeout(resolve, STAGGER_MS)).then(competing),
        ]);
      } finally {
        spy.mockRestore();
      }
    }

    /** Sau khi cả hai request xong, họ không còn token nào chưa thu hồi. */
    async function expectFamilyFullyRevoked(familyId: string): Promise<void> {
      const live = (await familyRows(familyId)).filter((row) => row.revokedAt === null);
      expect(live).toEqual([]);
    }

    it('logout racing a refresh with the same live token leaves no live token', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { r1 } = await loginNewUser();
        const { familyId } = await tokenRow(r1);

        const [refreshed, out] = await race(
          () => refresh(r1),
          () => logout(r1),
        );

        expect(out.status).toBe(204);
        expect([200, 401]).toContain(refreshed.status);
        await expectFamilyFullyRevoked(familyId);
        if (refreshed.status === 200) {
          await refresh(refreshTokenFrom(refreshed)).expect(401);
        }
      }
    });

    it('logout racing a refresh with a token rotated within 10 s leaves no live token', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { r1 } = await loginNewUser();
        const { familyId } = await tokenRow(r1);
        const r2 = refreshTokenFrom(await refresh(r1).expect(200));
        clock.advance(1_000);

        const [refreshed, out] = await race(
          () => refresh(r1),
          () => logout(r2),
        );

        expect(out.status).toBe(204);
        expect([200, 401]).toContain(refreshed.status);
        await expectFamilyFullyRevoked(familyId);
        if (refreshed.status === 200) {
          await refresh(refreshTokenFrom(refreshed)).expect(401);
        }
      }
    });

    it('reuse detection racing a refresh with the newest token leaves no live token', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { user, r1 } = await loginNewUser();
        const { familyId } = await tokenRow(r1);
        const r2 = refreshTokenFrom(await refresh(r1).expect(200));
        clock.advance(10_001);

        const [newest, reused] = await race(
          () => refresh(r2),
          () => refresh(r1),
        );

        expect(reused.status).toBe(401);
        expectRefreshCookieCleared(reused);
        expect([200, 401]).toContain(newest.status);
        await expectFamilyFullyRevoked(familyId);
        expect(warnLines(familyId)).toContainEqual(
          expect.objectContaining({ adminUserId: user.id, familyId }),
        );
      }
    });
  });
});
