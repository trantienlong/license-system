import { AuditAction, AuditEntityType, ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { verifyPassword } from '../src/common/auth/password';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { hashResetToken } from '../src/modules/admin-auth/password-reset.service';
import { hashRefreshToken } from '../src/modules/admin-auth/refresh-tokens.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  FORGOT_PASSWORD_STATUS_URL,
  FORGOT_PASSWORD_URL,
  LOGIN_URL,
  REFRESH_URL,
  RESET_PASSWORD_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { type CreateAdminUserInput, TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { CaptureStream, waitForLine } from './support/capture-stream';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  FakeSmtpServer,
  type ReceivedMessage,
  messageSubject,
  messageText,
} from './support/fake-smtp';

const AUDIT_LOGS_URL = '/api/admin/audit-logs';
const SMTP_PASSWORD = 'Smtp-Secret-Pass-9';
const SENDER = 'noreply@example.com';
const NEW_PASSWORD = 'Moi-1234';
const TTL_MS = 30 * 60_000;

const RESET_TOKEN_INVALID = {
  error: {
    code: 'RESET_TOKEN_INVALID',
    message: 'Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng.',
    details: {},
  },
};

interface TestUser {
  user: AdminUser;
  /** IP riêng của user (`X-Forwarded-For`), để lần đăng nhập sai không chạm khóa tạm của user khác. */
  ip: string;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('Forgot and reset password of the web admin (e2e)', () => {
  // Đồng hồ đứng yên, chỉ tua khi test hạn của token.
  const clock = new FakeClock();
  const logs = new CaptureStream();
  let smtp: FakeSmtpServer;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let settings: SettingsService;
  let env: Env;
  let admin: AdminUser;
  let adminToken: string;
  let userCounter = 0;

  beforeAll(async () => {
    smtp = await FakeSmtpServer.start();
    // global-setup tắt log; file này cần đọc log lỗi khi gửi email nền thất bại.
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'warn';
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
    settings = app.get(SettingsService);
    env = app.get<symbol, Env>(ENV);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      email: 'admin@example.com',
    });
    adminToken = app.get(AccessTokenService).sign(admin.id);
  });

  afterAll(async () => {
    await app.close();
    await smtp.close();
  });

  beforeEach(async () => {
    smtp.reset();
    await prisma.setting.deleteMany();
    await prisma.passwordResetToken.deleteMany();
  });

  const server = () => app.getHttpServer();

  /** Lưu SMTP trỏ vào máy chủ giả, qua đúng đường ghi của trang Cấu hình (mật khẩu được mã hóa). */
  async function configureSmtp(
    overrides: Partial<Record<'host' | 'user' | 'pass' | 'from', string>> = {},
  ) {
    await settings.updateSmtp(
      {
        host: smtp.host,
        port: smtp.port,
        user: 'mailer',
        pass: SMTP_PASSWORD,
        from: SENDER,
        ...overrides,
      },
      admin.id,
    );
  }

  async function newUser(input: Omit<CreateAdminUserInput, 'username'> = {}): Promise<TestUser> {
    userCounter += 1;
    const user = await createAdminUser(prisma, {
      username: `user${userCounter}`,
      email: `user${userCounter}@example.com`,
      ...input,
    });
    return { user, ip: `198.51.100.${userCounter}` };
  }

  const status = () => request(server()).get(FORGOT_PASSWORD_STATUS_URL);
  const forgot = (body: object) => request(server()).post(FORGOT_PASSWORD_URL).send(body);
  const reset = (body: object) => request(server()).post(RESET_PASSWORD_URL).send(body);
  const login = ({ user, ip }: TestUser, password: string) =>
    request(server())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', ip)
      .send({ username: user.username, password });
  const refresh = (token: string) =>
    request(server()).post(REFRESH_URL).set('Cookie', refreshCookieHeader(token));

  function linkPattern(): RegExp {
    return new RegExp(`${escapeRegExp(env.ADMIN_ORIGIN)}/reset-password\\?token=([A-Za-z0-9_-]+)`);
  }

  function tokenFrom(message: ReceivedMessage): string {
    const token = linkPattern().exec(messageText(message.raw))?.[1];
    if (!token) {
      throw new Error('Email không có link đặt lại mật khẩu');
    }
    return token;
  }

  /** Gửi yêu cầu quên mật khẩu cho user và trả token trong email nhận được. */
  async function requestLink({ user }: TestUser): Promise<string> {
    const before = smtp.messages.length;
    await forgot({ username: user.username }).expect(204);
    const messages = await smtp.waitForMessages(before + 1);
    return tokenFrom(messages[before]!);
  }

  async function passwordHashOf(userId: string): Promise<string> {
    return (await prisma.adminUser.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
  }

  const resetLogs = (userId: string) =>
    prisma.auditLog.findMany({ where: { action: AuditAction.PASSWORD_RESET, entityId: userId } });

  /** Chờ một lúc để email chạy nền (nếu có) kịp tới máy chủ giả. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  describe('GET /forgot-password/status', () => {
    it('answers exactly { enabled: false } then { enabled: true } after SMTP is saved, without a token', async () => {
      const before = await status().expect(200);
      expect(before.body).toStrictEqual({ enabled: false });

      await configureSmtp();

      const after = await status().expect(200);
      expect(after.body).toStrictEqual({ enabled: true });
      expect(after.text).not.toContain(smtp.host);
      expect(after.text).not.toContain(SENDER);
    });

    it('is disabled while the host or the sender is empty, enabled for a relay without login', async () => {
      await configureSmtp({ host: '' });
      expect((await status().expect(200)).body).toStrictEqual({ enabled: false });
      await configureSmtp({ from: '' });
      expect((await status().expect(200)).body).toStrictEqual({ enabled: false });
      await configureSmtp({ user: '', pass: '' });
      expect((await status().expect(200)).body).toStrictEqual({ enabled: true });
    });
  });

  describe('POST /forgot-password', () => {
    it('answers the same 204 for every username and emails the link only to the active user with an email', async () => {
      await configureSmtp();
      const withEmail = await newUser({ fullName: 'Trần Văn An' });
      const noEmail = await newUser({ email: null });
      const disabled = await newUser({ isActive: false });
      const deleted = await newUser({ deletedAt: new Date() });

      const usernames = [
        noEmail.user.username,
        'khong-ton-tai',
        disabled.user.username,
        deleted.user.username,
        // Khoảng trắng và chữ hoa: cùng quy tắc username với đăng nhập.
        `  ${withEmail.user.username.toUpperCase()} `,
      ];
      for (const username of usernames) {
        const res = await forgot({ username }).expect(204);
        expect(res.text).toBe('');
        expect(res.headers['content-type']).toBeUndefined();
      }

      const [message] = await smtp.waitForMessages(1);
      await settle();
      expect(smtp.messages).toHaveLength(1);
      expect(message).toMatchObject({
        from: SENDER,
        to: [withEmail.user.email],
        auth: { username: 'mailer', password: SMTP_PASSWORD },
      });
      expect(messageSubject(message!.raw)).toBe('Đặt lại mật khẩu License Admin');
      const text = messageText(message!.raw);
      expect(text).toContain('Xin chào Trần Văn An,');
      expect(text).toContain(`cho tài khoản ${withEmail.user.username}.`);
      expect(text).toContain('Link hết hạn sau 30 phút và chỉ dùng được một lần.');
      expect(text).toContain('Nếu bạn không yêu cầu, hãy bỏ qua email này.');
      const token = tokenFrom(message!);
      expect(text).toContain(`${env.ADMIN_ORIGIN}/reset-password?token=${token}`);

      // Chỉ một bản ghi token (của user có email), DB lưu sha256, không lưu token.
      const rows = await prisma.passwordResetToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        adminUserId: withEmail.user.id,
        tokenHash: hashResetToken(token),
        expiresAt: new Date(clock.now().getTime() + TTL_MS),
        createdAt: clock.now(),
        usedAt: null,
      });
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    // Story 7.2 (TCCN 13, FR-04): chỉ nhân viên nhận link; Admin quên mật khẩu dùng CLI
    // `reset-admin-password`. Phản hồi vẫn là 204 như mọi username.
    it('answers 204 to an ADMIN with an email without a token or an email', async () => {
      await configureSmtp();

      const res = await forgot({ username: 'admin' }).expect(204);

      expect(res.text).toBe('');
      await settle();
      expect(smtp.messages).toHaveLength(0);
      expect(await prisma.passwordResetToken.count()).toBe(0);
    });

    it.each([
      ['nothing is saved', null],
      ['the host is empty', { host: '' }],
      ['the sender is empty', { from: '' }],
    ])('answers 204 without a token or an email when %s', async (_name, overrides) => {
      if (overrides) {
        await configureSmtp(overrides);
      }
      const testUser = await newUser();

      const res = await forgot({ username: testUser.user.username }).expect(204);

      expect(res.text).toBe('');
      await settle();
      expect(await prisma.passwordResetToken.count()).toBe(0);
      expect(smtp.messages).toHaveLength(0);
      expect(smtp.authAttempts).toHaveLength(0);
    });

    it('answers 204 within a second while the SMTP server holds its greeting for 2 seconds, then delivers', async () => {
      smtp.configure({ greetingDelayMs: 2000 });
      await configureSmtp();
      const testUser = await newUser();

      const startedAt = Date.now();
      await forgot({ username: testUser.user.username }).expect(204);
      expect(Date.now() - startedAt).toBeLessThan(1000);

      expect(smtp.messages).toHaveLength(0);
      const [message] = await smtp.waitForMessages(1, 5000);
      expect(message?.to).toEqual([testUser.user.email]);
    });

    it('answers 204 within a second when SMTP rejects the login, and logs the failure without secrets', async () => {
      smtp.configure({ rejectAuth: true });
      await configureSmtp();
      const testUser = await newUser();

      const startedAt = Date.now();
      await forgot({ username: testUser.user.username }).expect(204);
      expect(Date.now() - startedAt).toBeLessThan(1000);

      const line = await waitForLine(
        logs,
        (entry) => entry.adminUserId === testUser.user.id && entry.reason === 'EAUTH',
      );
      expect(line).toMatchObject({ level: 50, context: 'PasswordResetService' });
      // Máy chủ nhận đúng mật khẩu SMTP đã giải mã, nhưng không email nào đi được.
      expect(smtp.authAttempts).toEqual([{ username: 'mailer', password: SMTP_PASSWORD }]);
      expect(smtp.messages).toHaveLength(0);

      const [row] = await prisma.passwordResetToken.findMany({
        where: { adminUserId: testUser.user.id },
      });
      const allLogs = logs.rawLines().join('\n');
      for (const secret of [SMTP_PASSWORD, 'reset-password?token=', row!.tokenHash]) {
        expect(allLogs).not.toContain(secret);
      }
    });

    it.each([
      ['an empty username', { username: '' }],
      ['a blank username', { username: '   ' }],
      ['a missing username', {}],
    ])('answers 400 VALIDATION_ERROR on username for %s', async (_name, body) => {
      await configureSmtp();

      const res = await forgot(body).expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
      expect(
        (res.body.error.details.fields as { field: string }[]).map((item) => item.field),
      ).toEqual(['username']);
    });
  });

  describe('POST /reset-password', () => {
    it('sets the new password, revokes the other session and writes a clean PASSWORD_RESET audit row', async () => {
      await configureSmtp();
      const testUser = await newUser({ mustChangePassword: true });
      const { user } = testUser;
      // Phiên ở một trình duyệt khác, đăng nhập trước khi đặt lại.
      const other = await login(testUser, TEST_PASSWORD).expect(200);
      const otherRefreshToken = refreshTokenFrom(other);
      const token = await requestLink(testUser);

      const res = await reset({ token, newPassword: NEW_PASSWORD })
        .set('User-Agent', 'e2e-reset-browser')
        .expect(204);
      expect(res.text).toBe('');

      // Mọi refresh token của user bị thu hồi lúc đặt lại.
      const sessions = await prisma.refreshToken.findMany({ where: { adminUserId: user.id } });
      expect(sessions.map((item) => item.tokenHash)).toEqual([hashRefreshToken(otherRefreshToken)]);
      expect(sessions[0]?.revokedAt).toEqual(clock.now());
      await refresh(otherRefreshToken).expect(401);
      await login(testUser, NEW_PASSWORD).expect(200);
      await login(testUser, TEST_PASSWORD).expect(401);

      const row = await prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.mustChangePassword).toBe(false);
      await expect(verifyPassword(row.passwordHash, NEW_PASSWORD)).resolves.toBe(true);
      const tokenRow = await prisma.passwordResetToken.findUniqueOrThrow({
        where: { tokenHash: hashResetToken(token) },
      });
      expect(tokenRow.usedAt).toEqual(clock.now());

      // Trang Nhật ký thấy đúng một dòng, không có token hay mật khẩu.
      const audit = await request(server())
        .get(AUDIT_LOGS_URL)
        .query({ action: AuditAction.PASSWORD_RESET })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(audit.body.total).toBe(1);
      expect(audit.body.items[0]).toMatchObject({
        action: AuditAction.PASSWORD_RESET,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: user.id,
        actorId: null,
        actor: null,
        customerId: null,
        before: { mustChangePassword: true },
        after: { mustChangePassword: false },
        userAgent: 'e2e-reset-browser',
      });
      for (const secret of [
        token,
        hashResetToken(token),
        NEW_PASSWORD,
        TEST_PASSWORD,
        row.passwordHash,
        'passwordHash',
      ]) {
        expect(audit.text).not.toContain(secret);
      }
    });

    it('lifts the temporary login lock of the username on the IP that reset the password', async () => {
      await configureSmtp();
      const testUser = await newUser();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await login(testUser, 'sai-mat-khau').expect(401);
      }
      await login(testUser, TEST_PASSWORD).expect(423);
      const token = await requestLink(testUser);

      await request(server())
        .post(RESET_PASSWORD_URL)
        .set('X-Forwarded-For', testUser.ip)
        .send({ token, newPassword: NEW_PASSWORD })
        .expect(204);

      await login(testUser, NEW_PASSWORD).expect(200);
    });

    it('rejects a token that was already used, keeping the password it set', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const token = await requestLink(testUser);
      await reset({ token, newPassword: NEW_PASSWORD }).expect(204);
      const hash = await passwordHashOf(testUser.user.id);

      await reset({ token, newPassword: 'Khac-5678' }).expect(400, RESET_TOKEN_INVALID);

      expect(await passwordHashOf(testUser.user.id)).toBe(hash);
      await login(testUser, NEW_PASSWORD).expect(200);
      expect(await resetLogs(testUser.user.id)).toHaveLength(1);
    });

    it('rejects a token created exactly 30 minutes ago, keeping the previous password', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const token = await requestLink(testUser);
      const hash = await passwordHashOf(testUser.user.id);

      clock.advance(TTL_MS);
      await reset({ token, newPassword: NEW_PASSWORD }).expect(400, RESET_TOKEN_INVALID);

      expect(await passwordHashOf(testUser.user.id)).toBe(hash);
      await login(testUser, TEST_PASSWORD).expect(200);
      expect(await resetLogs(testUser.user.id)).toHaveLength(0);
    });

    it('accepts a token 1 ms before it expires', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const token = await requestLink(testUser);

      clock.advance(TTL_MS - 1);
      await reset({ token, newPassword: NEW_PASSWORD }).expect(204);

      await login(testUser, NEW_PASSWORD).expect(200);
    });

    it('rejects an unknown token', async () => {
      await reset({ token: 'khong-phai-token-that', newPassword: NEW_PASSWORD }).expect(
        400,
        RESET_TOKEN_INVALID,
      );
    });

    it('rejects an older token of the user once a newer one has reset the password', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const older = await requestLink(testUser);
      const newer = await requestLink(testUser);

      await reset({ token: newer, newPassword: NEW_PASSWORD }).expect(204);
      const hash = await passwordHashOf(testUser.user.id);
      await reset({ token: older, newPassword: 'Khac-5678' }).expect(400, RESET_TOKEN_INVALID);

      expect(await passwordHashOf(testUser.user.id)).toBe(hash);
      const olderRow = await prisma.passwordResetToken.findUniqueOrThrow({
        where: { tokenHash: hashResetToken(older) },
      });
      expect(olderRow.usedAt).toEqual(clock.now());
    });

    it.each([
      ['disabled', { isActive: false }],
      ['deleted', { deletedAt: new Date() }],
    ])(
      'rejects the link of a user %s after it was sent, leaving the token unused',
      async (_name, change) => {
        await configureSmtp();
        const testUser = await newUser();
        const token = await requestLink(testUser);
        await prisma.adminUser.update({ where: { id: testUser.user.id }, data: change });
        const hash = await passwordHashOf(testUser.user.id);

        await reset({ token, newPassword: NEW_PASSWORD }).expect(400, RESET_TOKEN_INVALID);

        expect(await passwordHashOf(testUser.user.id)).toBe(hash);
        const row = await prisma.passwordResetToken.findUniqueOrThrow({
          where: { tokenHash: hashResetToken(token) },
        });
        expect(row.usedAt).toBeNull();
        expect(await resetLogs(testUser.user.id)).toHaveLength(0);
      },
    );

    it('answers 400 VALIDATION_ERROR on newPassword for 7 characters and keeps the token usable', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const token = await requestLink(testUser);
      const hash = await passwordHashOf(testUser.user.id);

      const res = await reset({ token, newPassword: '1234567' }).expect(400);

      expect(res.body).toStrictEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: ERROR_MESSAGES.VALIDATION_ERROR,
          details: {
            fields: [{ field: 'newPassword', message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' }],
          },
        },
      });
      expect(await passwordHashOf(testUser.user.id)).toBe(hash);

      await reset({ token, newPassword: NEW_PASSWORD }).expect(204);
      await login(testUser, NEW_PASSWORD).expect(200);
    });

    it.each([
      ['a missing token', { newPassword: NEW_PASSWORD }],
      ['an empty token', { token: '', newPassword: NEW_PASSWORD }],
      ['a token over 128 characters', { token: 't'.repeat(129), newPassword: NEW_PASSWORD }],
    ])('answers 400 VALIDATION_ERROR on token for %s', async (_name, body) => {
      const res = await reset(body).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(
        (res.body.error.details.fields as { field: string }[]).map((item) => item.field),
      ).toEqual(['token']);
    });

    it('lets exactly one of two concurrent resets with the same token win', async () => {
      await configureSmtp();
      const testUser = await newUser();
      const token = await requestLink(testUser);
      const passwords = ['Moi-aaaa1', 'Moi-bbbb2'] as const;

      const responses = await Promise.all(
        passwords.map((newPassword) => reset({ token, newPassword })),
      );

      expect(responses.map((res) => res.status).sort()).toEqual([204, 400]);
      const loser = responses.find((res) => res.status === 400);
      expect(loser?.body).toStrictEqual(RESET_TOKEN_INVALID);
      const winner = passwords[responses.findIndex((res) => res.status === 204)]!;
      const hash = await passwordHashOf(testUser.user.id);
      await expect(verifyPassword(hash, winner)).resolves.toBe(true);
      expect(await resetLogs(testUser.user.id)).toHaveLength(1);
    });
  });
});
