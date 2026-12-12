import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  AuditAction,
  AuditEntityType,
  CURRENT_PASSWORD_REQUIRED_MESSAGE,
  type ClientLoginResponse,
  type CustomerTempPassword,
  ERROR_MESSAGES,
  ErrorCode,
  LICENSE_PAYLOAD_KEYS,
  type LicenseCheckResponse,
  type LicenseEnvelope,
  type LicensePayloadV1,
  NEW_PASSWORD_SAME_MESSAGE,
} from '@license-system/shared';
import type request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import type { Customer } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { CaptureStream } from './support/capture-stream';
import {
  clientApiCall,
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  randomFingerprint,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import { type ScopeActors, createScopeActors } from './support/scope-actors';

const MINUTE = 60_000;
/** 2026-12-10 12:00 giờ VN. Đồng hồ của app chỉ đi khi test gọi `clock.advance`. */
const NOW = new Date('2026-12-10T05:00:00.000Z');

/** 23:59:59 giờ VN của ngày VN `NOW` + `days`. */
function endOfVnDayPlus(days: number): Date {
  return new Date(Date.UTC(2026, 11, 10 + days, 16, 59, 59));
}

interface ClientSessionHeaders {
  token: string;
  fingerprint: string;
  sessionId: string;
}

/** JSON có BigInt (`AuditLog.id`). */
function json(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
}

describe('Client change password and logout (e2e)', () => {
  const clock = new FakeClock(NOW);
  const stream = new CaptureStream();
  /** Mọi mật khẩu đã gửi trong file (login, change-password), để kiểm log và nhật ký (TCCN 8). */
  const sentPasswords = new Set<string>();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let publicKeys: Record<string, string>;
  let passwordSeq = 0;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này đọc mọi dòng log mức info (TCCN 8).
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'info';
    try {
      app = await createTestApp({ clock, logDestination: stream });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
    await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD' });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Mật khẩu mới, khó trùng với chuỗi khác trong log (ghi lại để kiểm TCCN 8). */
  function newPassword(label: string): string {
    passwordSeq += 1;
    const password = `Mk36-${label}-${passwordSeq}-Zq!`;
    sentPasswords.add(password);
    return password;
  }

  /** Khách đăng nhập được bằng `password`, còn hạn 10 ngày, người phụ trách A. */
  async function newCustomer(
    password: string,
    { mustChangePassword = false }: { mustChangePassword?: boolean } = {},
  ): Promise<Customer> {
    const customer = await createLoginCustomer(prisma, {
      ownerId: actors.staffA.id,
      expiresAt: endOfVnDayPlus(10),
      password,
    });
    return mustChangePassword
      ? prisma.customer.update({ where: { id: customer.id }, data: { mustChangePassword } })
      : customer;
  }

  function login(customer: Pick<Customer, 'username'>, password: string, fingerprint?: string) {
    sentPasswords.add(password);
    return clientLogin(app, { username: customer.username, password, fingerprint });
  }

  async function loginSession(
    customer: Pick<Customer, 'username'>,
    password: string,
  ): Promise<ClientSessionHeaders & { body: ClientLoginResponse }> {
    const fingerprint = randomFingerprint();
    const res = await login(customer, password, fingerprint);
    expect(res.status).toBe(200);
    const body = res.body as ClientLoginResponse;
    const payload = decodeLicense<LicensePayloadV1>(body.envelope);
    return { token: body.sessionToken, fingerprint, sessionId: payload.sessionId!, body };
  }

  function changePassword(
    session: Partial<ClientSessionHeaders>,
    body: { currentPassword?: unknown; newPassword?: unknown },
  ) {
    for (const value of [body.currentPassword, body.newPassword]) {
      if (typeof value === 'string' && value !== '') {
        sentPasswords.add(value);
      }
    }
    return clientApiCall(app, 'post', '/auth/change-password', {
      token: session.token,
      fingerprint: session.fingerprint,
      body,
    });
  }

  function logout(session: Partial<ClientSessionHeaders>) {
    return clientApiCall(app, 'post', '/auth/logout', {
      token: session.token,
      fingerprint: session.fingerprint,
    });
  }

  function check(session: ClientSessionHeaders) {
    return clientLicenseCall(app, 'check', session);
  }

  /** Check thành công: 200 `{ envelope }`, chữ ký xác minh bằng `LicenseSigner.publicKey()`. */
  async function checkPayload(session: ClientSessionHeaders): Promise<LicensePayloadV1> {
    const res = await check(session);
    expect(res.status).toBe(200);
    const { envelope } = res.body as LicenseCheckResponse;
    return verified(envelope);
  }

  function verified(envelope: LicenseEnvelope): LicensePayloadV1 {
    expect(Object.keys(envelope)).toEqual(['kid', 'license', 'sig']);
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    return payload;
  }

  /** Lỗi đúng `{ error: { code, message, details } }`. */
  function expectError(
    res: request.Response,
    status: number,
    code: ErrorCode,
    details: Record<string, unknown> = {},
  ): void {
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message: ERROR_MESSAGES[code], details } });
    expect(Object.keys((res.body as { error: object }).error)).toEqual([
      'code',
      'message',
      'details',
    ]);
  }

  function expectNoContent(res: request.Response): void {
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
  }

  async function stored(customer: Pick<Customer, 'id'>) {
    return prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
      select: { passwordHash: true, mustChangePassword: true },
    });
  }

  async function sessionRow(session: Pick<ClientSessionHeaders, 'sessionId'>) {
    return prisma.clientSession.findUniqueOrThrow({
      where: { id: session.sessionId },
      select: { endedAt: true, endReason: true },
    });
  }

  function passwordChangeAudits(customer: Pick<Customer, 'id'>) {
    return prisma.auditLog.findMany({
      where: { action: AuditAction.CUSTOMER_PASSWORD_CHANGE, customerId: customer.id },
      orderBy: { id: 'asc' },
    });
  }

  /** Đúng một dòng `CUSTOMER_PASSWORD_CHANGE` của khách, actor null, chỉ có cờ trước / sau. */
  async function expectOneAudit(customer: Pick<Customer, 'id'>, before: boolean): Promise<void> {
    const rows = await passwordChangeAudits(customer);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: null,
      actorRole: null,
      action: AuditAction.CUSTOMER_PASSWORD_CHANGE,
      entityType: AuditEntityType.CUSTOMER,
      entityId: customer.id,
      customerId: customer.id,
      before: { mustChangePassword: before },
      after: { mustChangePassword: false },
    });
  }

  describe('normal change (TCCN 5)', () => {
    it('rejects a missing or wrong current password and a short new one, then changes it', async () => {
      const oldPassword = newPassword('old');
      const nextPassword = newPassword('next');
      const k = await newCustomer(oldPassword);
      const session = await loginSession(k, oldPassword);
      const before = await stored(k);

      const missing = {
        fields: [{ field: 'currentPassword', message: CURRENT_PASSWORD_REQUIRED_MESSAGE }],
      };
      expectError(
        await changePassword(session, { newPassword: nextPassword }),
        400,
        ErrorCode.VALIDATION_ERROR,
        missing,
      );
      expectError(
        await changePassword(session, { currentPassword: '', newPassword: nextPassword }),
        400,
        ErrorCode.VALIDATION_ERROR,
        missing,
      );
      expectError(
        await changePassword(session, {
          currentPassword: newPassword('wrong'),
          newPassword: nextPassword,
        }),
        400,
        ErrorCode.INVALID_CURRENT_PASSWORD,
      );
      expectError(
        await changePassword(session, { currentPassword: oldPassword, newPassword: 'Mk36-7c' }),
        400,
        ErrorCode.VALIDATION_ERROR,
        { fields: [{ field: 'newPassword', message: 'Mật khẩu phải có ít nhất 8 ký tự.' }] },
      );
      // Mật khẩu mới trùng mật khẩu hiện tại: không phải đổi mật khẩu.
      expectError(
        await changePassword(session, { currentPassword: oldPassword, newPassword: oldPassword }),
        400,
        ErrorCode.VALIDATION_ERROR,
        { fields: [{ field: 'newPassword', message: NEW_PASSWORD_SAME_MESSAGE }] },
      );
      // Các lần lỗi: mật khẩu không đổi, không nhật ký.
      expect(await stored(k)).toEqual(before);
      expect(await passwordChangeAudits(k)).toEqual([]);

      expectNoContent(
        await changePassword(session, { currentPassword: oldPassword, newPassword: nextPassword }),
      );

      const after = await stored(k);
      expect(after.passwordHash).not.toBe(before.passwordHash);
      expect(after.passwordHash).toMatch(/^\$argon2id\$/);
      expect(after.mustChangePassword).toBe(false);
      await expectOneAudit(k, false);
      // Phiên hiện tại vẫn check được (trước khi đăng nhập lại, KICK_OLD sẽ kết thúc nó).
      expect((await checkPayload(session)).sessionId).toBe(session.sessionId);
      expect(await sessionRow(session)).toEqual({ endedAt: null, endReason: null });

      expectError(
        await login(k, oldPassword, session.fingerprint),
        401,
        ErrorCode.INVALID_CREDENTIALS,
      );
      const relogin = await login(k, nextPassword, session.fingerprint);
      expect(relogin.status).toBe(200);
      expect((relogin.body as ClientLoginResponse).mustChangePassword).toBe(false);
    });

    it('answers 400 on newPassword for a body without it, before checking the current password', async () => {
      const password = newPassword('body');
      const k = await newCustomer(password);
      const session = await loginSession(k, password);

      expectError(
        await changePassword(session, { currentPassword: password }),
        400,
        ErrorCode.VALIDATION_ERROR,
        { fields: [{ field: 'newPassword', message: 'Nhập mật khẩu.' }] },
      );
      expect(await passwordChangeAudits(k)).toEqual([]);
    });
  });

  describe('forced change (TCCN 6)', () => {
    it('blocks account and renewal-info, accepts only newPassword, then check answers 200', async () => {
      const k = await newCustomer(newPassword('initial'));
      // Người bán reset mật khẩu (Story 2.5): khách đăng nhập bằng mật khẩu tạm, bị buộc đổi.
      const reset = await actors.asAdmin().post(`/api/admin/customers/${k.id}/reset-password`);
      expect(reset.status).toBe(200);
      const { tempPassword } = reset.body as CustomerTempPassword;
      const session = await loginSession(k, tempPassword);
      expect(session.body.mustChangePassword).toBe(true);
      const before = await stored(k);

      for (const path of ['/account', '/renewal-info']) {
        expectError(
          await clientApiCall(app, 'get', path, session),
          403,
          ErrorCode.MUST_CHANGE_PASSWORD,
        );
      }
      expectError(await check(session), 403, ErrorCode.MUST_CHANGE_PASSWORD);

      // Gửi lại đúng mật khẩu tạm: bị từ chối, vẫn bị buộc đổi, không nhật ký.
      expectError(
        await changePassword(session, { newPassword: tempPassword }),
        400,
        ErrorCode.VALIDATION_ERROR,
        { fields: [{ field: 'newPassword', message: NEW_PASSWORD_SAME_MESSAGE }] },
      );
      expect(await stored(k)).toEqual(before);
      expect(await passwordChangeAudits(k)).toEqual([]);

      const nextPassword = newPassword('forced');
      expectNoContent(await changePassword(session, { newPassword: nextPassword }));

      const after = await stored(k);
      expect(after.mustChangePassword).toBe(false);
      expect(after.passwordHash).not.toBe(before.passwordHash);
      await expectOneAudit(k, true);
      const payload = await checkPayload(session);
      expect(payload).toMatchObject({ status: 'ACTIVE', sessionId: session.sessionId });
      expect((await clientApiCall(app, 'get', '/account', session)).status).toBe(200);
      expectError(await login(k, tempPassword), 401, ErrorCode.INVALID_CREDENTIALS);
    });

    it('ignores a current password sent by a forced customer', async () => {
      const password = newPassword('ignored');
      const k = await newCustomer(password, { mustChangePassword: true });
      const session = await loginSession(k, password);

      expectNoContent(
        await changePassword(session, {
          currentPassword: newPassword('not-checked'),
          newPassword: newPassword('forced-2'),
        }),
      );

      expect((await stored(k)).mustChangePassword).toBe(false);
      await expectOneAudit(k, true);
    });
  });

  describe('forced change of a locked or deleted customer', () => {
    it.each([
      ['locked', 'LOCKED', 'Nợ tiền tháng 11'],
      ['soft-deleted', 'DELETED', null],
    ])(
      'lets a %s customer change the password, then check shows %s',
      async (state, status, reason) => {
        const password = newPassword(`state-${state}`);
        const k = await newCustomer(password, { mustChangePassword: true });
        const session = await loginSession(k, password);
        const res =
          reason === null
            ? await actors.asAdmin().delete(`/api/admin/customers/${k.id}`)
            : await actors.asAdmin().post(`/api/admin/customers/${k.id}/lock`).send({ reason });
        expect([200, 204]).toContain(res.status);

        // Bước 5 của guard đứng trước envelope LOCKED / DELETED.
        expectError(await check(session), 403, ErrorCode.MUST_CHANGE_PASSWORD);
        expectNoContent(
          await changePassword(session, { newPassword: newPassword(`new-${state}`) }),
        );

        expect((await stored(k)).mustChangePassword).toBe(false);
        await expectOneAudit(k, true);
        expect(await checkPayload(session)).toMatchObject({ status, reason });
      },
    );
  });

  describe('logout (TCCN 7)', () => {
    it('ends the session with LOGOUT at now; the same token then gets 401 SESSION_REVOKED', async () => {
      const password = newPassword('logout');
      const k = await newCustomer(password);
      const p = await loginSession(k, password);
      clock.advance(7 * MINUTE);
      const auditsBefore = await prisma.auditLog.count();

      expectNoContent(await logout(p));

      expect(await sessionRow(p)).toEqual({ endedAt: clock.now(), endReason: 'LOGOUT' });
      expectError(await check(p), 401, ErrorCode.SESSION_REVOKED);
      // Phiên đã kết thúc: guard trả 401, `endReason` giữ nguyên.
      expectError(await logout(p), 401, ErrorCode.SESSION_REVOKED);
      expect((await sessionRow(p)).endReason).toBe('LOGOUT');
      expect(await prisma.auditLog.count()).toBe(auditsBefore);
    });

    it('lets a customer forced to change the password log out', async () => {
      const password = newPassword('forced-logout');
      const q = await newCustomer(password, { mustChangePassword: true });
      const session = await loginSession(q, password);
      expectError(await check(session), 403, ErrorCode.MUST_CHANGE_PASSWORD);

      expectNoContent(await logout(session));

      expect(await sessionRow(session)).toEqual({ endedAt: clock.now(), endReason: 'LOGOUT' });
      // Đăng xuất không đổi cờ buộc đổi mật khẩu.
      expect((await stored(q)).mustChangePassword).toBe(true);
      expectError(await check(session), 401, ErrorCode.SESSION_REVOKED);
    });
  });

  describe('scope of the session (TCCN 8, write)', () => {
    it('changes the password and ends the session of the session customer only', async () => {
      const passwordK = newPassword('scope-k');
      const passwordL = newPassword('scope-l');
      const k = await newCustomer(passwordK);
      const l = await newCustomer(passwordL);
      const sessionK = await loginSession(k, passwordK);
      const sessionL = await loginSession(l, passwordL);
      const hashK = (await stored(k)).passwordHash;

      expectNoContent(
        await changePassword(sessionL, {
          currentPassword: passwordL,
          newPassword: newPassword('scope-l-new'),
        }),
      );
      expect((await stored(k)).passwordHash).toBe(hashK);
      expect((await stored(l)).passwordHash).not.toBe((await stored(k)).passwordHash);
      await expectOneAudit(l, false);
      expect(await passwordChangeAudits(k)).toEqual([]);

      expectNoContent(await logout(sessionL));
      expect((await sessionRow(sessionL)).endReason).toBe('LOGOUT');
      expect(await sessionRow(sessionK)).toEqual({ endedAt: null, endReason: null });
      expect((await checkPayload(sessionK)).customerId).toBe(k.id);
    });

    it.each(['/auth/change-password', '/auth/logout'])(
      'answers 401 SESSION_REVOKED on %s for a web admin token',
      async (path) => {
        const password = newPassword('admin-token');
        const k = await newCustomer(password);
        const session = await loginSession(k, password);
        const adminToken = app.get(AccessTokenService).sign(actors.admin.id);
        const hash = (await stored(k)).passwordHash;

        expectError(
          await clientApiCall(app, 'post', path, {
            token: adminToken,
            fingerprint: session.fingerprint,
            body: { currentPassword: password, newPassword: newPassword('admin-new') },
          }),
          401,
          ErrorCode.SESSION_REVOKED,
        );

        expect((await stored(k)).passwordHash).toBe(hash);
        expect(await sessionRow(session)).toEqual({ endedAt: null, endReason: null });
        expect(await passwordChangeAudits(k)).toEqual([]);
      },
    );
  });

  describe('secrets (TCCN 8)', () => {
    // Chạy sau mọi test khác của file: kiểm mọi dòng log và mọi dòng nhật ký đã ghi.
    it('never writes a password sent by the software into a log line or an audit row', async () => {
      const lines = stream.rawLines();
      // LOG_LEVEL=info: có dòng log request (mức 30), không chỉ dòng warn.
      expect(stream.lines().some((line) => line.level === 30)).toBe(true);
      expect(sentPasswords.size).toBeGreaterThan(10);

      const audits = json(await prisma.auditLog.findMany());
      expect(audits).toContain(AuditAction.CUSTOMER_PASSWORD_CHANGE);
      for (const password of sentPasswords) {
        expect(audits).not.toContain(password);
        for (const line of lines) {
          expect(line).not.toContain(password);
        }
      }
      expect(audits).not.toContain('$argon2');
    });
  });
});
