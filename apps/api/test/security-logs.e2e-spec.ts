import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { AdminRole } from '../src/generated/prisma/client';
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
import { createAdminUser } from './support/admin-users';
import { CaptureStream, type LogLine } from './support/capture-stream';
import {
  DEFAULT_APP_VERSION,
  clientApiCall,
  clientLicenseCall,
  clientLogin,
  randomFingerprint,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeSmtpServer, messageText } from './support/fake-smtp';

/*
 * Story 7.2 (TCCN 7, NFR-01, NFR-09): chạy đủ chuỗi thao tác có bí mật với header `Authorization`,
 * `Cookie`, `Referer` thật, chụp mọi dòng log (mức trace) của một app, rồi kiểm không dòng log và
 * không dòng `AuditLog` nào chứa bí mật ở dạng gốc. Bí mật là chuỗi giả sinh trong test.
 */

jest.setTimeout(60_000);

/** Chuỗi ngẫu nhiên dễ nhận ra trong log nếu bị lộ. */
function secret(label: string): string {
  return `${label}-${randomBytes(12).toString('base64url')}`;
}

const ADMIN_PASSWORD = secret('admin-pass');
const WRONG_PASSWORD = secret('wrong-pass');
const ADMIN_NEW_PASSWORD = secret('admin-new');
const STAFF_PASSWORD = secret('staff-pass');
const STAFF_RESET_PASSWORD = secret('staff-reset');
const CUSTOMER_PASSWORD = secret('cust-pass');
const CUSTOMER_NEW_PASSWORD = secret('cust-new');
const SMTP_PASSWORD = secret('smtp-pass');

describe('Secrets never reach the logs or the audit log (e2e)', () => {
  const stream = new CaptureStream();
  /** Mọi bí mật xuất hiện trong chuỗi thao tác (thêm dần: token, mật khẩu tạm, …). */
  const secrets = new Map<string, string>([
    ['admin password', ADMIN_PASSWORD],
    ['wrong password', WRONG_PASSWORD],
    ['admin new password', ADMIN_NEW_PASSWORD],
    ['staff password', STAFF_PASSWORD],
    ['staff reset password', STAFF_RESET_PASSWORD],
    ['customer password', CUSTOMER_PASSWORD],
    ['customer new password', CUSTOMER_NEW_PASSWORD],
    ['SMTP password', SMTP_PASSWORD],
  ]);
  let smtp: FakeSmtpServer;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let env: Env;
  let ipCounter = 0;

  beforeAll(async () => {
    smtp = await FakeSmtpServer.start();
    // global-setup tắt log; file này chụp mọi dòng ở mức thấp nhất.
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'trace';
    try {
      app = await createTestApp({ logDestination: stream });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    env = app.get<symbol, Env>(ENV);
    // Nội dung khóa bí mật Ed25519 (từng dòng base64 của PEM) cũng là bí mật.
    const pem = readFileSync(env.LICENSE_PRIVATE_KEY_PATH, 'utf8');
    pem
      .split('\n')
      .filter((line) => line.length > 0 && !line.startsWith('-----'))
      .forEach((line, index) => secrets.set(`private key line ${index}`, line));
  });

  afterAll(async () => {
    await app.close();
    await smtp.close();
  });

  function nextIp(): string {
    ipCounter += 1;
    return `100.64.0.${ipCounter}`;
  }

  const http = () => request(app.getHttpServer());
  /** Trang web admin gửi `Referer`; trang đặt lại mật khẩu có token trong URL. */
  const referer = (path = '/') => `${env.ADMIN_ORIGIN}${path}`;

  /** Thêm một bí mật vừa nhận được (token, mật khẩu tạm) vào danh sách kiểm. */
  function track(label: string, value: unknown): string {
    if (typeof value !== 'string' || value.length < 8) {
      throw new Error(`Thiếu bí mật ${label}`);
    }
    secrets.set(label, value);
    return value;
  }

  it('runs the whole flow, then finds no secret in any log line or audit row', async () => {
    const auditStart = await prisma.auditLog.count();
    const admin = await createAdminUser(prisma, {
      username: 'log.admin',
      role: AdminRole.ADMIN,
      password: ADMIN_PASSWORD,
    });

    // Đăng nhập web admin sai rồi đúng, làm mới token.
    await http()
      .post(LOGIN_URL)
      .set('X-Forwarded-For', nextIp())
      .set('Referer', referer('/login'))
      .send({ username: admin.username, password: WRONG_PASSWORD })
      .expect(401);
    const loggedIn = await http()
      .post(LOGIN_URL)
      .set('X-Forwarded-For', nextIp())
      .set('Referer', referer('/login'))
      .send({ username: admin.username, password: ADMIN_PASSWORD })
      .expect(200);
    const accessToken = track(
      'access token',
      (loggedIn.body as { accessToken: string }).accessToken,
    );
    const r1 = track('refresh token 1', refreshTokenFrom(loggedIn));
    const refreshed = await http()
      .post(REFRESH_URL)
      .set('X-Forwarded-For', nextIp())
      .set('Cookie', refreshCookieHeader(r1))
      .set('Referer', referer('/'))
      .expect(200);
    const r2 = track('refresh token 2', refreshTokenFrom(refreshed));
    const accessToken2 = track(
      'access token 2',
      (refreshed.body as { accessToken: string }).accessToken,
    );

    const asAdmin = (method: 'get' | 'post' | 'put' | 'patch', url: string) =>
      http()
        [method](url)
        .set('Authorization', `Bearer ${accessToken2}`)
        .set('Cookie', refreshCookieHeader(r2))
        .set('Referer', referer('/settings'))
        .set('X-Forwarded-For', nextIp());

    // Lưu SMTP (mật khẩu được mã hóa) và gửi email thử.
    await asAdmin('put', '/api/admin/settings/smtp')
      .send({
        host: smtp.host,
        port: smtp.port,
        user: 'mailer',
        pass: SMTP_PASSWORD,
        from: 'noreply@example.com',
      })
      .expect(200);
    await asAdmin('post', '/api/admin/settings/smtp/test')
      .send({ to: 'nhan@example.com' })
      .expect(204);
    await smtp.waitForMessages(1);

    // Tạo nhân viên (mật khẩu) và reset mật khẩu nhân viên (mật khẩu tạm).
    const staff = await asAdmin('post', '/api/admin/staff')
      .send({
        fullName: 'Nhân viên log',
        username: 'log.staff',
        password: STAFF_PASSWORD,
        email: 'log.staff@example.com',
      })
      .expect(201);
    const staffId = (staff.body as { id: string }).id;
    const staffReset = await asAdmin('post', `/api/admin/staff/${staffId}/reset-password`).expect(
      200,
    );
    track('staff temp password', (staffReset.body as { tempPassword: string }).tempPassword);

    // Quên và đặt lại mật khẩu của nhân viên (link có token, trang đặt lại gửi Referer có token).
    await http()
      .post(FORGOT_PASSWORD_URL)
      .set('X-Forwarded-For', nextIp())
      .set('Referer', referer('/forgot-password'))
      .send({ username: 'log.staff' })
      .expect(204);
    const [, resetMail] = await smtp.waitForMessages(2);
    const resetToken = track(
      'reset token',
      /reset-password\?token=([A-Za-z0-9_-]+)/.exec(messageText(resetMail!.raw))?.[1],
    );
    await http()
      .post(RESET_PASSWORD_URL)
      .set('X-Forwarded-For', nextIp())
      .set('Referer', referer(`/reset-password?token=${resetToken}`))
      .send({ token: resetToken, newPassword: STAFF_RESET_PASSWORD })
      .expect(204);

    // Tạo khách (mật khẩu), đăng nhập phần mềm, check, heartbeat.
    const customer = await asAdmin('post', '/api/admin/customers')
      .send({
        fullName: 'Khách log',
        username: 'log.khach',
        password: CUSTOMER_PASSWORD,
        activation: 'TRIAL',
      })
      .expect(201);
    const customerId = (customer.body as { id: string }).id;
    const fingerprint = randomFingerprint();
    const clientSession = await clientLogin(app, {
      username: 'log.khach',
      password: CUSTOMER_PASSWORD,
      fingerprint,
    }).expect(200);
    const sessionToken = track(
      'session token',
      (clientSession.body as { sessionToken: string }).sessionToken,
    );
    const opened = { token: sessionToken, fingerprint };
    await clientLicenseCall(app, 'check', opened).expect(200);
    await clientLicenseCall(app, 'heartbeat', opened).expect(200);

    // Reset mật khẩu khách (mật khẩu tạm), đăng nhập lại và đổi mật khẩu phần mềm.
    const customerReset = await asAdmin(
      'post',
      `/api/admin/customers/${customerId}/reset-password`,
    ).expect(200);
    const customerTemp = track(
      'customer temp password',
      (customerReset.body as { tempPassword: string }).tempPassword,
    );
    const forced = await clientLogin(app, {
      username: 'log.khach',
      password: customerTemp,
      fingerprint,
    }).expect(200);
    const forcedToken = track(
      'session token 2',
      (forced.body as { sessionToken: string }).sessionToken,
    );
    await clientApiCall(app, 'post', '/auth/change-password', {
      token: forcedToken,
      fingerprint,
      appVersion: DEFAULT_APP_VERSION,
      body: { currentPassword: customerTemp, newPassword: CUSTOMER_NEW_PASSWORD },
    }).expect(204);

    // Đổi mật khẩu web admin (giữ phiên hiện tại bằng cookie), rồi một lỗi 500.
    await http()
      .post(CHANGE_PASSWORD_URL)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', refreshCookieHeader(r2))
      .set('Referer', referer('/change-password'))
      .set('X-Forwarded-For', nextIp())
      .send({ currentPassword: ADMIN_PASSWORD, newPassword: ADMIN_NEW_PASSWORD })
      .expect(200);
    await http()
      .get('/api/test-probe/boom')
      .set('Authorization', `Bearer ${accessToken2}`)
      .set('X-Forwarded-For', nextIp())
      .expect(500);

    // pino-http ghi dòng log khi phản hồi 'finish': chờ cho chắc mọi dòng đã vào stream.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const raw = stream.rawLines();
    const lines: LogLine[] = stream.lines();
    expect(lines.filter((line) => line.msg === 'request completed').length).toBeGreaterThan(15);
    expect(lines.some((line) => line.level === 10 || line.level === 20 || line.level === 30)).toBe(
      true,
    );

    const leaks: string[] = [];
    for (const [label, value] of secrets) {
      for (const line of raw) {
        if (line.includes(value)) {
          leaks.push(`${label}: ${line.slice(0, 200)}`);
        }
      }
    }
    expect(leaks).toEqual([]);

    // Bốn header nhạy cảm bị che ở mọi dòng log của request / phản hồi.
    const requests = lines.filter((line) => line.req !== undefined);
    const headersOf = (line: LogLine, key: 'req' | 'res') =>
      (line[key] as { headers?: Record<string, unknown> } | undefined)?.headers ?? {};
    for (const name of ['authorization', 'cookie', 'referer']) {
      const values = requests.map((line) => headersOf(line, 'req')[name]).filter(Boolean);
      expect(values.length).toBeGreaterThan(0);
      expect(new Set(values)).toEqual(new Set(['[REDACTED]']));
    }
    const setCookies = lines
      .map((line) => headersOf(line, 'res')['set-cookie'])
      .filter((value) => value !== undefined);
    expect(setCookies.length).toBeGreaterThan(0);
    expect(new Set(setCookies)).toEqual(new Set(['[REDACTED]']));

    // Không dòng nhật ký nào tạo trong chuỗi thao tác chứa bí mật.
    const audits = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(audits.length - auditStart).toBeGreaterThan(5);
    const auditText = JSON.stringify(audits, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    const auditLeaks = [...secrets].filter(([, value]) => auditText.includes(value));
    expect(auditLeaks.map(([label]) => label)).toEqual([]);
  });
});
