import { randomBytes } from 'node:crypto';
import { ERROR_MESSAGES, ErrorCode, SMTP_PASSWORD_REENTER_MESSAGE } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { type CliDeps, runCli } from '../src/cli/run-cli';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { hashResetToken } from '../src/modules/admin-auth/password-reset.service';
import { hashRefreshToken } from '../src/modules/admin-auth/refresh-tokens.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  CHANGE_PASSWORD_URL,
  FORGOT_PASSWORD_URL,
  LOGIN_URL,
  REFRESH_URL,
  RESET_PASSWORD_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { FakeSmtpServer, type ReceivedMessage, messageText } from './support/fake-smtp';

/*
 * Story 7.2: refresh token tái sử dụng (TCCN 6), mật khẩu SMTP khi đổi máy chủ hoặc tài khoản
 * (TCCN 11), link đặt lại cũ bị vô hiệu (TCCN 12), quên mật khẩu chỉ cho nhân viên (TCCN 13), đăng
 * nhập sai song song không vượt mốc 5 lần (rủi ro đã chấp nhận của plan Story 1.4, nay sửa).
 */

const SMTP_PASSWORD = `smtp-${randomBytes(9).toString('base64url')}`;
const SENDER = 'noreply@example.com';
const NEW_PASSWORD = 'Mat-khau-moi-123';

const RESET_TOKEN_INVALID = {
  error: {
    code: ErrorCode.RESET_TOKEN_INVALID,
    message: ERROR_MESSAGES[ErrorCode.RESET_TOKEN_INVALID],
    details: {},
  },
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('Security of the web admin sign-in (e2e)', () => {
  // Đồng hồ đứng yên, chỉ tua khi test ân hạn 10 giây của refresh token.
  const clock = new FakeClock();
  let smtp: FakeSmtpServer;
  let attackerSmtp: FakeSmtpServer;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let env: Env;
  let admin: AdminUser;
  let ipCounter = 0;
  let userCounter = 0;

  beforeAll(async () => {
    [smtp, attackerSmtp] = await Promise.all([FakeSmtpServer.start(), FakeSmtpServer.start()]);
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    env = app.get<symbol, Env>(ENV);
    admin = await createAdminUser(prisma, {
      username: 'sec.admin',
      role: AdminRole.ADMIN,
      email: 'admin@example.com',
    });
  });

  afterAll(async () => {
    await app.close();
    await Promise.all([smtp.close(), attackerSmtp.close()]);
  });

  /** IP riêng mỗi request (dải 192.0.2.0/24, quay vòng): khóa tạm và throttler không chạm nhau. */
  function nextIp(): string {
    ipCounter = (ipCounter % 254) + 1;
    return `192.0.2.${ipCounter}`;
  }

  const http = () => request(app.getHttpServer());
  const bearer = (user: Pick<AdminUser, 'id'>) =>
    `Bearer ${app.get(AccessTokenService).sign(user.id)}`;
  const asAdmin = {
    get: (url: string) =>
      http().get(url).set('Authorization', bearer(admin)).set('X-Forwarded-For', nextIp()),
    post: (url: string) =>
      http().post(url).set('Authorization', bearer(admin)).set('X-Forwarded-For', nextIp()),
    put: (url: string) =>
      http().put(url).set('Authorization', bearer(admin)).set('X-Forwarded-For', nextIp()),
    patch: (url: string) =>
      http().patch(url).set('Authorization', bearer(admin)).set('X-Forwarded-For', nextIp()),
    delete: (url: string) =>
      http().delete(url).set('Authorization', bearer(admin)).set('X-Forwarded-For', nextIp()),
  };

  async function newStaff(): Promise<AdminUser> {
    userCounter += 1;
    return createAdminUser(prisma, {
      username: `sec.staff${userCounter}`,
      email: `staff${userCounter}@example.com`,
    });
  }

  const login = (username: string, password: string, ip = nextIp()) =>
    http().post(LOGIN_URL).set('X-Forwarded-For', ip).send({ username, password });
  const refresh = (token: string) =>
    http()
      .post(REFRESH_URL)
      .set('Cookie', refreshCookieHeader(token))
      .set('X-Forwarded-For', nextIp());
  const reset = (token: string, newPassword = NEW_PASSWORD) =>
    http().post(RESET_PASSWORD_URL).set('X-Forwarded-For', nextIp()).send({ token, newPassword });
  const forgot = (username: string) =>
    http().post(FORGOT_PASSWORD_URL).set('X-Forwarded-For', nextIp()).send({ username });

  /** Lưu SMTP qua đúng route của trang Cấu hình. */
  const putSmtp = (body: object) => asAdmin.put('/api/admin/settings/smtp').send(body);

  async function configureSmtp(): Promise<void> {
    await putSmtp({
      host: smtp.host,
      port: smtp.port,
      user: 'mailer',
      pass: SMTP_PASSWORD,
      from: SENDER,
    }).expect(200);
  }

  function tokenFrom(message: ReceivedMessage): string {
    const pattern = new RegExp(
      `${escapeRegExp(env.ADMIN_ORIGIN)}/reset-password\\?token=([A-Za-z0-9_-]+)`,
    );
    const token = pattern.exec(messageText(message.raw))?.[1];
    if (!token) {
      throw new Error('Email không có link đặt lại mật khẩu');
    }
    return token;
  }

  /** Gửi yêu cầu quên mật khẩu và trả token trong email nhận được. */
  async function requestLink(user: Pick<AdminUser, 'username'>): Promise<string> {
    const before = smtp.messages.length;
    await forgot(user.username).expect(204);
    const messages = await smtp.waitForMessages(before + 1);
    return tokenFrom(messages[before]!);
  }

  const hashOf = async (userId: string) =>
    (await prisma.adminUser.findUniqueOrThrow({ where: { id: userId } })).passwordHash;

  const tokenRow = (token: string) =>
    prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: hashResetToken(token) } });

  /** Chờ một lúc để email chạy nền (nếu có) kịp tới máy chủ giả. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  describe('refresh token reuse (TCCN 6)', () => {
    async function loginRefreshTwice() {
      const user = await newStaff();
      const res = await login(user.username, TEST_PASSWORD).expect(200);
      const r1 = refreshTokenFrom(res);
      const r2 = refreshTokenFrom(await refresh(r1).expect(200));
      const r3 = refreshTokenFrom(await refresh(r2).expect(200));
      const { familyId } = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(r1) },
      });
      return { r1, r2, r3, familyId };
    }

    it('revokes the whole family when R1 is reused more than 10 s later, so R3 fails too', async () => {
      const { r1, r3, familyId } = await loginRefreshTwice();

      clock.advance(10_001);
      await refresh(r1).expect(401);

      const family = await prisma.refreshToken.findMany({ where: { familyId } });
      expect(family).toHaveLength(3);
      expect(family.every((token) => token.revokedAt !== null)).toBe(true);
      await refresh(r3).expect(401);
    });

    it('issues a new token of the same family for a token rotated within 10 s', async () => {
      const { r2, r3, familyId } = await loginRefreshTwice();

      clock.advance(9_000);
      const again = refreshTokenFrom(await refresh(r2).expect(200));

      const row = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(again) },
      });
      expect(row.familyId).toBe(familyId);
      expect(row.revokedAt).toBeNull();
      await refresh(r3).expect(200);
    });
  });

  describe('SMTP password when the server or the account changes (TCCN 11)', () => {
    beforeEach(async () => {
      smtp.reset();
      attackerSmtp.reset();
      await configureSmtp();
    });

    it.each([
      ['the host and port', () => ({ host: 'localhost', port: attackerSmtp.port })],
      ['the user', () => ({ user: 'ke-tan-cong' })],
    ])(
      'answers 400 for a change of %s that keeps ••••, changes nothing and mails nothing new',
      async (_name, change) => {
        const before = await prisma.setting.findUniqueOrThrow({ where: { key: 'smtp' } });
        const auditBefore = await prisma.auditLog.count();

        const res = await putSmtp({
          host: smtp.host,
          port: smtp.port,
          user: 'mailer',
          pass: '••••',
          from: SENDER,
          ...change(),
        });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: {
            code: ErrorCode.VALIDATION_ERROR,
            message: ERROR_MESSAGES[ErrorCode.VALIDATION_ERROR],
            details: { fields: [{ field: 'pass', message: SMTP_PASSWORD_REENTER_MESSAGE }] },
          },
        });
        const after = await prisma.setting.findUniqueOrThrow({ where: { key: 'smtp' } });
        expect(after.value).toEqual(before.value);
        expect(await prisma.auditLog.count()).toBe(auditBefore);

        // Email thử đi bằng cấu hình đã lưu: tới máy chủ cũ, máy chủ mới không nhận gì.
        await asAdmin
          .post('/api/admin/settings/smtp/test')
          .send({ to: 'nhan@example.com' })
          .expect(204);
        await smtp.waitForMessages(1);
        await settle();
        expect(attackerSmtp.messages).toHaveLength(0);
        expect(attackerSmtp.authAttempts).toHaveLength(0);
      },
    );

    it('keeps the stored password when only the port and the sender change with ••••', async () => {
      await putSmtp({
        host: smtp.host,
        port: attackerSmtp.port,
        user: 'mailer',
        pass: '••••',
        from: 'khac@example.com',
      }).expect(200);

      await asAdmin
        .post('/api/admin/settings/smtp/test')
        .send({ to: 'nhan@example.com' })
        .expect(204);
      const [message] = await attackerSmtp.waitForMessages(1);
      expect(message?.auth).toEqual({ username: 'mailer', password: SMTP_PASSWORD });
      expect(message?.from).toBe('khac@example.com');
    });
  });

  describe('old reset links are invalidated (TCCN 12)', () => {
    beforeAll(async () => {
      smtp.reset();
      await configureSmtp();
    });

    /** Link cũ: 400 `RESET_TOKEN_INVALID`, đã đánh dấu dùng, mật khẩu không đổi. */
    async function expectOldLinkRejected(userId: string, token: string): Promise<void> {
      const hash = await hashOf(userId);
      await reset(token).expect(400, RESET_TOKEN_INVALID);
      expect((await tokenRow(token)).usedAt).not.toBeNull();
      expect(await hashOf(userId)).toBe(hash);
    }

    /** Link mới đặt lại được, rồi đăng nhập bằng mật khẩu mới. */
    async function expectNewLinkWorks(user: AdminUser): Promise<void> {
      const token = await requestLink(user);
      await reset(token).expect(204);
      await login(user.username, NEW_PASSWORD).expect(200);
    }

    it('after the user changes their own password', async () => {
      const user = await newStaff();
      const old = await requestLink(user);

      await http()
        .post(CHANGE_PASSWORD_URL)
        .set('Authorization', bearer(user))
        .set('X-Forwarded-For', nextIp())
        .send({ currentPassword: TEST_PASSWORD, newPassword: 'Tu-doi-mat-khau-1' })
        .expect(200);

      await expectOldLinkRejected(user.id, old);
      await expectNewLinkWorks(user);
    });

    it('after the ADMIN resets the staff password', async () => {
      const user = await newStaff();
      const old = await requestLink(user);

      await asAdmin.post(`/api/admin/staff/${user.id}/reset-password`).expect(200);

      await expectOldLinkRejected(user.id, old);
      await expectNewLinkWorks(user);
    });

    it('after the ADMIN changes the staff email', async () => {
      const user = await newStaff();
      const old = await requestLink(user);

      await asAdmin
        .patch(`/api/admin/staff/${user.id}`)
        .send({ email: `moi.${user.username}@example.com` })
        .expect(200);

      await expectOldLinkRejected(user.id, old);
      const before = smtp.messages.length;
      await expectNewLinkWorks(user);
      expect(smtp.messages[before]?.to).toEqual([`moi.${user.username}@example.com`]);
    });

    it('after the ADMIN disables the staff, even once enabled again', async () => {
      const user = await newStaff();
      const old = await requestLink(user);

      await asAdmin.patch(`/api/admin/staff/${user.id}`).send({ isActive: false }).expect(200);
      await expectOldLinkRejected(user.id, old);

      await asAdmin.patch(`/api/admin/staff/${user.id}`).send({ isActive: true }).expect(200);
      await expectOldLinkRejected(user.id, old);
      await expectNewLinkWorks(user);
    });

    it('after the ADMIN soft-deletes the staff, which gets no new link either', async () => {
      const user = await newStaff();
      const old = await requestLink(user);

      await asAdmin.delete(`/api/admin/staff/${user.id}`).expect(204);

      await expectOldLinkRejected(user.id, old);
      const tokensBefore = await prisma.passwordResetToken.count();
      await forgot(user.username).expect(204);
      await settle();
      expect(await prisma.passwordResetToken.count()).toBe(tokensBefore);
    });

    it('after `cli reset-admin-password` for an ADMIN with an unused link', async () => {
      const target = await createAdminUser(prisma, {
        username: 'sec.admin.cli',
        role: AdminRole.ADMIN,
        email: 'cli@example.com',
      });
      // ADMIN không còn nhận link qua email (TCCN 13): tạo token thẳng trong DB.
      const insertToken = async () => {
        const token = randomBytes(32).toString('base64url');
        await prisma.passwordResetToken.create({
          data: {
            adminUserId: target.id,
            tokenHash: hashResetToken(token),
            expiresAt: new Date(clock.now().getTime() + 30 * 60_000),
            createdAt: clock.now(),
          },
        });
        return token;
      };
      const old = await insertToken();
      const out = { log: jest.fn(), error: jest.fn() };
      const deps: CliDeps = { prisma, env: {}, out };

      expect(await runCli(['reset-admin-password', target.username], deps)).toBe(0);

      await expectOldLinkRejected(target.id, old);
      await reset(await insertToken()).expect(204);
      await login(target.username, NEW_PASSWORD).expect(200);
    });
  });

  describe('forgot password for staff only (TCCN 13)', () => {
    beforeEach(async () => {
      smtp.reset();
      await configureSmtp();
    });

    it('answers ADMIN and STAFF the same 204, mailing a link to the STAFF only', async () => {
      const staff = await newStaff();
      const tokensBefore = await prisma.passwordResetToken.count();

      const forAdmin = await forgot(admin.username);
      const forStaff = await forgot(staff.username);

      for (const res of [forAdmin, forStaff]) {
        expect(res.status).toBe(204);
        expect(res.text).toBe('');
        expect(res.headers['content-type']).toBeUndefined();
      }
      const [message] = await smtp.waitForMessages(1);
      await settle();
      expect(smtp.messages).toHaveLength(1);
      expect(message?.to).toEqual([staff.email]);
      const rows = await prisma.passwordResetToken.findMany({ orderBy: { createdAt: 'asc' } });
      expect(rows).toHaveLength(tokensBefore + 1);
      expect(rows.filter((row) => row.adminUserId === admin.id)).toHaveLength(0);
      await reset(tokenFrom(message!)).expect(204);
    });
  });

  describe('parallel wrong logins (login attempts reservation)', () => {
    it('answers at most 5 × 401 for 10 parallel wrong logins, the rest 423, then locks', async () => {
      const user = await newStaff();
      const ip = '198.18.0.1';

      const results = await Promise.all(
        Array.from({ length: 10 }, () => login(user.username, 'mat-khau-sai', ip)),
      );
      const statuses = results.map((res) => res.status).sort();

      expect(statuses).toEqual([401, 401, 401, 401, 401, 423, 423, 423, 423, 423]);
      await login(user.username, TEST_PASSWORD, ip).expect(423);
      await login(user.username, TEST_PASSWORD, '198.18.0.2').expect(200);
    });
  });
});
