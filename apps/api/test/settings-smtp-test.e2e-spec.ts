import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { ERROR_MESSAGES } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { SettingsService } from '../src/modules/settings/settings.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeSmtpServer, messageSubject, messageText } from './support/fake-smtp';

const SMTP_TEST_URL = '/api/admin/settings/smtp/test';
const SMTP_PASSWORD = 'Smtp-Secret-Pass-7';
const SENDER = 'noreply@example.com';
const RECIPIENT = 'nhan@example.com';

const UNAUTHORIZED = {
  error: { code: 'UNAUTHORIZED', message: ERROR_MESSAGES.UNAUTHORIZED, details: {} },
};
const FORBIDDEN = {
  error: { code: 'FORBIDDEN', message: ERROR_MESSAGES.FORBIDDEN, details: {} },
};
const SMTP_NOT_CONFIGURED = {
  error: {
    code: 'SMTP_NOT_CONFIGURED',
    message: 'Chưa cấu hình SMTP. Lưu máy chủ và email người gửi trước.',
    details: {},
  },
};

function smtpSendFailed(reason: string) {
  return {
    error: {
      code: 'SMTP_SEND_FAILED',
      message: 'Không gửi được email. Kiểm tra lại cấu hình SMTP.',
      details: { reason },
    },
  };
}

/** Một cổng trên 127.0.0.1 vừa được mở rồi đóng: kết nối tới sẽ bị từ chối. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

describe('POST /api/admin/settings/smtp/test (e2e)', () => {
  let smtp: FakeSmtpServer;
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let settings: SettingsService;
  let admin: AdminUser;
  let adminToken: string;
  let staffToken: string;

  beforeAll(async () => {
    smtp = await FakeSmtpServer.start();
    app = await createTestApp();
    prisma = app.get(PrismaService);
    settings = app.get(SettingsService);
    const tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, { username: 'admin', role: AdminRole.ADMIN });
    const staff = await createAdminUser(prisma, { username: 'an' });
    adminToken = tokens.sign(admin.id);
    staffToken = tokens.sign(staff.id);
  });

  afterAll(async () => {
    await app.close();
    await smtp.close();
  });

  beforeEach(async () => {
    smtp.reset();
    await prisma.setting.deleteMany();
    await prisma.auditLog.deleteMany();
  });

  /** Lưu SMTP trỏ vào máy chủ giả, qua đúng đường ghi của trang Cấu hình (mật khẩu được mã hóa). */
  async function configureSmtp(
    overrides: Partial<{
      host: string;
      port: number;
      user: string;
      pass: string;
      from: string;
    }> = {},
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

  const sendTest = (body: object, token: string | null = adminToken) => {
    const req = request(app.getHttpServer()).post(SMTP_TEST_URL);
    return (token === null ? req : req.set('Authorization', `Bearer ${token}`)).send(body);
  };

  it('sends the test email to the recipient, logging in with the decrypted password', async () => {
    await configureSmtp();
    const auditsBefore = await prisma.auditLog.count();

    const res = await sendTest({ to: ` ${RECIPIENT} ` }).expect(204);

    expect(res.text).toBe('');
    const [message] = await smtp.waitForMessages(1);
    expect(smtp.messages).toHaveLength(1);
    expect(message).toMatchObject({
      from: SENDER,
      to: [RECIPIENT],
      auth: { username: 'mailer', password: SMTP_PASSWORD },
    });
    expect(messageSubject(message!.raw)).toBe('Email thử từ License Admin');
    expect(messageText(message!.raw).trim()).toBe(
      'Cấu hình SMTP của License Admin gửi được email.',
    );
    // Gửi email thử không đổi dữ liệu: không ghi nhật ký.
    expect(await prisma.auditLog.count()).toBe(auditsBefore);
  });

  it('sends through a relay without AUTH when no SMTP user is saved', async () => {
    await configureSmtp({ user: '', pass: '' });

    await sendTest({ to: RECIPIENT }).expect(204);

    const [message] = await smtp.waitForMessages(1);
    expect(message?.auth).toBeNull();
    expect(smtp.authAttempts).toHaveLength(0);
  });

  it('answers 502 SMTP_SEND_FAILED with reason EAUTH when the server rejects the login', async () => {
    smtp.configure({ rejectAuth: true });
    await configureSmtp();

    const res = await sendTest({ to: RECIPIENT }).expect(502, smtpSendFailed('EAUTH'));

    expect(res.text).not.toContain(SMTP_PASSWORD);
    // Máy chủ đã nhận đúng mật khẩu đã giải mã, nhưng từ chối.
    expect(smtp.authAttempts).toEqual([{ username: 'mailer', password: SMTP_PASSWORD }]);
    expect(smtp.messages).toHaveLength(0);
  });

  it('answers 502 SMTP_SEND_FAILED with a connection reason when the port is closed', async () => {
    await configureSmtp({ port: await closedPort() });

    await sendTest({ to: RECIPIENT }).expect(502, smtpSendFailed('ESOCKET'));
  });

  it('answers 502 SMTP_SEND_FAILED with reason UNKNOWN when the stored password cannot be decrypted', async () => {
    await configureSmtp();
    const row = await prisma.setting.findUniqueOrThrow({ where: { key: 'smtp' } });
    await prisma.setting.update({
      where: { key: 'smtp' },
      data: { value: { ...(row.value as object), pass: 'khong-phai-ban-ma-hoa' } },
    });

    await sendTest({ to: RECIPIENT }).expect(502, smtpSendFailed('UNKNOWN'));

    expect(smtp.authAttempts).toHaveLength(0);
    expect(smtp.messages).toHaveLength(0);
  });

  it('answers 400 SMTP_NOT_CONFIGURED when the host is empty and the stored password cannot be decrypted', async () => {
    await configureSmtp({ host: '' });
    const row = await prisma.setting.findUniqueOrThrow({ where: { key: 'smtp' } });
    await prisma.setting.update({
      where: { key: 'smtp' },
      data: { value: { ...(row.value as object), pass: 'khong-phai-ban-ma-hoa' } },
    });

    await sendTest({ to: RECIPIENT }).expect(400, SMTP_NOT_CONFIGURED);

    expect(smtp.messages).toHaveLength(0);
  });

  it.each([
    ['nothing is saved', null],
    ['the host is empty', { host: '' }],
    ['the sender is empty', { from: '' }],
  ])('answers 400 SMTP_NOT_CONFIGURED when %s', async (_name, overrides) => {
    if (overrides) {
      await configureSmtp(overrides);
    }

    await sendTest({ to: RECIPIENT }).expect(400, SMTP_NOT_CONFIGURED);

    expect(smtp.messages).toHaveLength(0);
  });

  it.each([
    ['an invalid address', { to: 'abc' }],
    ['a missing address', {}],
  ])('answers 400 VALIDATION_ERROR on to for %s', async (_name, body) => {
    await configureSmtp();

    await sendTest(body).expect(400, {
      error: {
        code: 'VALIDATION_ERROR',
        message: ERROR_MESSAGES.VALIDATION_ERROR,
        details: { fields: [{ field: 'to', message: 'Email nhận không hợp lệ.' }] },
      },
    });

    expect(smtp.messages).toHaveLength(0);
  });

  it('answers 403 FORBIDDEN to STAFF and 401 UNAUTHORIZED without a token', async () => {
    await configureSmtp();

    await sendTest({ to: RECIPIENT }, staffToken).expect(403, FORBIDDEN);
    await sendTest({ to: RECIPIENT }, null).expect(401, UNAUTHORIZED);

    expect(smtp.messages).toHaveLength(0);
    expect(smtp.authAttempts).toHaveLength(0);
  });
});
