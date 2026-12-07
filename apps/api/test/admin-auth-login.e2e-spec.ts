import { ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { runCli } from '../src/cli/run-cli';
import { AdminRole } from '../src/generated/prisma/client';
import { hashRefreshToken } from '../src/modules/admin-auth/refresh-tokens.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  ME_URL,
  cookieAttributes,
  decodeJwt,
  refreshSetCookie,
  refreshTokenFrom,
} from './support/admin-auth';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';

const SEED_PASSWORD = 'mat-khau-seed-123';
const WRONG_PASSWORD = 'mat-khau-sai';
const MINUTE = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const INVALID_CREDENTIALS = {
  error: {
    code: 'INVALID_CREDENTIALS',
    message: 'Sai tên đăng nhập hoặc mật khẩu.',
    details: {},
  },
};
const ACCOUNT_TEMP_LOCKED = {
  error: {
    code: 'ACCOUNT_TEMP_LOCKED',
    message: 'Tài khoản tạm khóa 15 phút do nhập sai nhiều lần.',
    details: {},
  },
};
const ACCOUNT_DISABLED = {
  error: { code: 'ACCOUNT_DISABLED', message: 'Tài khoản đã bị khóa. Liên hệ Admin.', details: {} },
};

/** Mỗi test dùng IP riêng, vì bộ đếm sai giữ trong bộ nhớ của app (dùng chung trong file). */
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${ipCounter}`;
}

describe('Admin login (e2e)', () => {
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (username: unknown, password: unknown, ip: string) =>
    request(app.getHttpServer())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', ip)
      .send({ username, password });

  async function failTimes(times: number, username: string, ip: string): Promise<void> {
    for (let i = 0; i < times; i++) {
      const res = await login(username, WRONG_PASSWORD, ip);
      expect(res.status).toBe(401);
      expect(res.body).toEqual(INVALID_CREDENTIALS);
    }
  }

  it('logs the seeded Admin in: 15-minute access token in the body, refresh token only in a 7-day cookie', async () => {
    const out = { log: jest.fn(), error: jest.fn() };
    const env = { SEED_ADMIN_USERNAME: 'admin', SEED_ADMIN_PASSWORD: SEED_PASSWORD };
    expect(await runCli(['seed-admin'], { prisma, env, out })).toBe(0);
    const admin = await prisma.adminUser.findFirstOrThrow({ where: { username: 'admin' } });
    const ip = nextIp();

    const res = await login(' Admin ', SEED_PASSWORD, ip).expect(200);

    // Body: đúng hai trường, không có refresh token.
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn']);
    expect(res.body.expiresIn).toBe(900);
    const { header, payload } = decodeJwt(res.body.accessToken as string);
    expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
    const iat = Math.floor(clock.now().getTime() / 1000);
    expect(payload).toEqual({ sub: admin.id, iat, exp: iat + 900 });

    // Cookie: HttpOnly, Secure, SameSite=Strict, Path=/api/admin/auth, Max-Age 7 ngày.
    const setCookie = refreshSetCookie(res)!;
    const attrs = cookieAttributes(setCookie);
    expect(attrs).toMatchObject({
      'max-age': '604800',
      path: '/api/admin/auth',
      httponly: true,
      secure: true,
      samesite: 'Strict',
    });
    const refreshToken = refreshTokenFrom(res);
    expect(Buffer.from(refreshToken, 'base64url')).toHaveLength(32);
    expect(res.text).not.toContain(refreshToken);

    // DB: một dòng mới, chỉ lưu sha256, họ mới, hết hạn sau 7 ngày theo clock.
    const rows = await prisma.refreshToken.findMany({ where: { adminUserId: admin.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tokenHash: hashRefreshToken(refreshToken),
      revokedAt: null,
      ip,
      expiresAt: new Date(clock.now().getTime() + 7 * 24 * 60 * MINUTE),
    });
    expect(rows[0].familyId).toMatch(UUID);
    expect(rows[0].tokenHash).not.toBe(refreshToken);

    // Access token dùng được ngay.
    await request(app.getHttpServer())
      .get(ME_URL)
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);

    // Đăng nhập lần nữa: họ mới.
    await login('admin', SEED_PASSWORD, ip).expect(200);
    const families = await prisma.refreshToken.findMany({ where: { adminUserId: admin.id } });
    expect(new Set(families.map((row) => row.familyId)).size).toBe(2);
  });

  it('answers a wrong password and an unknown username identically', async () => {
    await createAdminUser(prisma, { username: 'an-sai' });

    const existing = await login('an-sai', WRONG_PASSWORD, nextIp());
    const unknown = await login('khong-ton-tai', WRONG_PASSWORD, nextIp());

    expect(existing.status).toBe(401);
    expect(unknown.status).toBe(existing.status);
    expect(existing.body).toEqual(INVALID_CREDENTIALS);
    expect(unknown.body).toEqual(existing.body);
    expect(refreshSetCookie(existing)).toBeUndefined();
    expect(refreshSetCookie(unknown)).toBeUndefined();
  });

  it('counts and locks an unknown username the same way', async () => {
    const ip = nextIp();

    await failTimes(5, 'ma', ip);

    await login('ma', WRONG_PASSWORD, ip).expect(423, ACCOUNT_TEMP_LOCKED);
  });

  it('does not count an invalid body as a failed attempt', async () => {
    await createAdminUser(prisma, { username: 'an-body' });
    const ip = nextIp();
    await failTimes(4, 'an-body', ip);

    for (const body of [{ username: 'an-body' }, { username: 'an-body', password: '' }, {}]) {
      const res = await request(app.getHttpServer())
        .post(LOGIN_URL)
        .set('X-Forwarded-For', ip)
        .send(body)
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    await login('an-body', TEST_PASSWORD, ip).expect(200);
  });

  it('locks username + IP for 15 minutes after 5 failures, without touching AdminUser or other IPs', async () => {
    const an = await createAdminUser(prisma, { username: 'an' });
    const ipA = nextIp();
    const ipB = nextIp();

    await failTimes(5, 'an', ipA);

    // Lần 6 từ A, kể cả đúng mật khẩu: 423. Cùng lúc IP B đúng mật khẩu: 200, và A vẫn 423.
    const locked = await login('an', TEST_PASSWORD, ipA).expect(423);
    expect(locked.body).toEqual(ACCOUNT_TEMP_LOCKED);
    expect(refreshSetCookie(locked)).toBeUndefined();
    await login('an', TEST_PASSWORD, ipB).expect(200);
    await login(' AN ', TEST_PASSWORD, ipA).expect(423, ACCOUNT_TEMP_LOCKED);

    // Không lưu gì lên AdminUser.
    await expect(prisma.adminUser.findUniqueOrThrow({ where: { id: an.id } })).resolves.toEqual(an);

    // Hết khóa đúng 15 phút sau lần sai thứ 5.
    clock.advance(15 * MINUTE - 1);
    await login('an', TEST_PASSWORD, ipA).expect(423);
    clock.advance(1);
    await login('an', TEST_PASSWORD, ipA).expect(200);
  });

  it('clears the counter on a successful login: 4 failures, success, 4 failures is not locked', async () => {
    await createAdminUser(prisma, { username: 'an-xoa' });
    const ip = nextIp();

    await failTimes(4, 'an-xoa', ip);
    await login('an-xoa', TEST_PASSWORD, ip).expect(200);
    await failTimes(4, 'an-xoa', ip);

    await login('an-xoa', TEST_PASSWORD, ip).expect(200);
  });

  it('forgets failures older than 15 minutes: 4 failures, +15 minutes, 1 failure is not locked', async () => {
    await createAdminUser(prisma, { username: 'an-rai-rac' });
    const ip = nextIp();

    await failTimes(4, 'an-rai-rac', ip);
    clock.advance(15 * MINUTE);
    await failTimes(1, 'an-rai-rac', ip);

    await login('an-rai-rac', TEST_PASSWORD, ip).expect(200);
  });

  it.each([
    { name: 'disabled', username: 'nv-tat', extra: { isActive: false } },
    {
      name: 'soft-deleted',
      username: 'nv-xoa',
      extra: { deletedAt: new Date('2026-12-01T00:00:00Z') },
    },
  ])(
    'rejects a $name account with 403 ACCOUNT_DISABLED, issuing no token',
    async ({ username, extra }) => {
      const user = await createAdminUser(prisma, { username, ...extra });
      const ip = nextIp();

      const res = await login(username, TEST_PASSWORD, ip).expect(403);

      expect(res.body).toEqual(ACCOUNT_DISABLED);
      expect(refreshSetCookie(res)).toBeUndefined();
      await expect(prisma.refreshToken.count({ where: { adminUserId: user.id } })).resolves.toBe(0);
      // Mật khẩu sai thì vẫn 401.
      await login(username, WRONG_PASSWORD, ip).expect(401, INVALID_CREDENTIALS);
    },
  );

  it('neither counts nor clears failures when a disabled account gives the right password', async () => {
    await createAdminUser(prisma, { username: 'nv-tat-dem', isActive: false });
    const ip = nextIp();

    await failTimes(4, 'nv-tat-dem', ip);
    await login('nv-tat-dem', TEST_PASSWORD, ip).expect(403, ACCOUNT_DISABLED);
    await login('nv-tat-dem', TEST_PASSWORD, ip).expect(403, ACCOUNT_DISABLED);
    await failTimes(1, 'nv-tat-dem', ip);

    await login('nv-tat-dem', TEST_PASSWORD, ip).expect(423, ACCOUNT_TEMP_LOCKED);
  });

  it('logs in the active user when a deleted user had the same username', async () => {
    await createAdminUser(prisma, {
      username: 'trung',
      password: 'mat-khau-cu-123',
      role: AdminRole.ADMIN,
      deletedAt: new Date('2026-11-01T00:00:00Z'),
    });
    const active = await createAdminUser(prisma, { username: 'trung' });
    const ip = nextIp();

    const res = await login('trung', TEST_PASSWORD, ip).expect(200);

    expect(decodeJwt(res.body.accessToken as string).payload.sub).toBe(active.id);
    await login('trung', 'mat-khau-cu-123', ip).expect(401, INVALID_CREDENTIALS);
  });

  it('checks the most recently deleted user when no active user has the username', async () => {
    await createAdminUser(prisma, {
      username: 'cu',
      password: 'mat-khau-cu-nhat',
      deletedAt: new Date('2026-10-01T00:00:00Z'),
    });
    await createAdminUser(prisma, {
      username: 'cu',
      password: 'mat-khau-moi-hon',
      deletedAt: new Date('2026-11-01T00:00:00Z'),
    });
    const ip = nextIp();

    await login('cu', 'mat-khau-moi-hon', ip).expect(403, ACCOUNT_DISABLED);
    await login('cu', 'mat-khau-cu-nhat', ip).expect(401, INVALID_CREDENTIALS);
  });

  it('uses the shared Vietnamese messages', () => {
    expect(INVALID_CREDENTIALS.error.message).toBe(ERROR_MESSAGES.INVALID_CREDENTIALS);
    expect(ACCOUNT_TEMP_LOCKED.error.message).toBe(ERROR_MESSAGES.ACCOUNT_TEMP_LOCKED);
    expect(ACCOUNT_DISABLED.error.message).toBe(ERROR_MESSAGES.ACCOUNT_DISABLED);
  });
});
