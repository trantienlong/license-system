import { AuditAction, AuditEntityType } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { REDACTED } from '../src/common/audit/audit-record';
import { AuditService } from '../src/common/audit/audit.service';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { type AdminUser, AdminRole } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  LOGOUT_URL,
  REFRESH_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';

const PROBE_URL = '/api/test-probe/audit';

interface ProbeOptions {
  ip: string;
  userAgent: string;
  delayMs?: number;
}

describe('AuditService (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let audit: AuditService;
  let tokens: AccessTokenService;
  let admin: AdminUser;
  let staff: AdminUser;

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    audit = app.get(AuditService);
    tokens = app.get(AccessTokenService);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Nguyễn Quản Trị',
    });
    staff = await createAdminUser(prisma, { username: 'an', fullName: 'Trần Văn An' });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.auditLog.deleteMany();
  });

  /** POST tới route thử bằng access token của `user`, từ IP và user agent cho trước. */
  function probe(user: AdminUser, body: object, { ip, userAgent, delayMs }: ProbeOptions) {
    const req = request(app.getHttpServer())
      .post(PROBE_URL)
      .set('Authorization', `Bearer ${tokens.sign(user.id)}`)
      .set('X-Forwarded-For', ip)
      .set('User-Agent', userAgent);
    return (delayMs === undefined ? req : req.query({ delayMs })).send(body);
  }

  const entry = (entityId: string, extra: object = {}) => ({
    action: AuditAction.ADMIN_PASSWORD_RESET,
    entityType: AuditEntityType.ADMIN_USER,
    entityId,
    ...extra,
  });

  it('records the actor, IP, user agent and before / after of a request with a JSON body', async () => {
    await probe(
      admin,
      entry(staff.id, {
        customerId: '7d0f3c1a-2b4c-4d5e-8f6a-7b8c9d0e1f2a',
        before: { mustChangePassword: false, fullName: 'Trần Văn An' },
        after: { mustChangePassword: true, fullName: 'Trần Văn Ân' },
      }),
      { ip: '203.0.113.10', userAgent: 'Mozilla/5.0 (e2e) AuditProbe/1.0' },
    ).expect(204);

    const rows = await prisma.auditLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: admin.id,
      actorRole: AdminRole.ADMIN,
      action: 'ADMIN_PASSWORD_RESET',
      entityType: 'AdminUser',
      entityId: staff.id,
      customerId: '7d0f3c1a-2b4c-4d5e-8f6a-7b8c9d0e1f2a',
      before: { mustChangePassword: false, fullName: 'Trần Văn An' },
      after: { mustChangePassword: true, fullName: 'Trần Văn Ân' },
      ip: '203.0.113.10',
      userAgent: 'Mozilla/5.0 (e2e) AuditProbe/1.0',
    });
    expect(rows[0]?.createdAt).toBeInstanceOf(Date);
  });

  it('redacts secrets at every depth, keeping the keys and mustChangePassword', async () => {
    const secrets = {
      password: 'pw-SECRET-1',
      nested: { token: 'tok-SECRET-2', keep: 'giữ' },
      smtp: { host: 'smtp.x.vn', pass: 'smtp-SECRET-3' },
      items: [{ passwordHash: 'hash-SECRET-4' }],
      pass: 'flat-SECRET-5',
      refreshToken: 'rt-SECRET-6',
      mustChangePassword: true,
    };

    await probe(
      admin,
      entry(staff.id, { before: secrets, after: { newPassword: 'np-SECRET-7' } }),
      {
        ip: '203.0.113.11',
        userAgent: 'UA',
      },
    ).expect(204);

    const row = await prisma.auditLog.findFirstOrThrow();
    expect(row.before).toEqual({
      password: REDACTED,
      nested: { token: REDACTED, keep: 'giữ' },
      smtp: { host: 'smtp.x.vn', pass: REDACTED },
      items: [{ passwordHash: REDACTED }],
      pass: REDACTED,
      refreshToken: REDACTED,
      mustChangePassword: true,
    });
    expect(row.after).toEqual({ newPassword: REDACTED });
    // Đọc thẳng chữ trong DB: không còn giá trị bí mật nào.
    const [raw] = await prisma.$queryRaw<{ text: string }[]>`
      SELECT concat_ws(' ', "before"::text, "after"::text) AS text FROM "AuditLog"`;
    expect(raw?.text).not.toMatch(/SECRET/);
  });

  it('keeps two concurrent requests apart: each row has the actor and IP of its own request', async () => {
    const [slow, fast] = await Promise.all([
      probe(admin, entry('slow'), { ip: '198.51.100.1', userAgent: 'UA admin', delayMs: 150 }),
      probe(staff, entry('fast'), { ip: '198.51.100.2', userAgent: 'UA staff' }),
    ]);
    expect(slow.status).toBe(204);
    expect(fast.status).toBe(204);

    const rows = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    // Request của staff ghi xong trong lúc request của admin còn chờ: hai request chồng lên nhau.
    expect(rows.map((row) => row.entityId)).toEqual(['fast', 'slow']);
    expect(rows).toEqual([
      expect.objectContaining({
        entityId: 'fast',
        actorId: staff.id,
        actorRole: AdminRole.STAFF,
        ip: '198.51.100.2',
        userAgent: 'UA staff',
      }),
      expect.objectContaining({
        entityId: 'slow',
        actorId: admin.id,
        actorRole: AdminRole.ADMIN,
        ip: '198.51.100.1',
        userAgent: 'UA admin',
      }),
    ]);
  });

  it('cuts the user agent to 512 characters', async () => {
    await probe(admin, entry('ua'), { ip: '203.0.113.12', userAgent: 'U'.repeat(600) }).expect(204);

    const row = await prisma.auditLog.findFirstOrThrow();
    expect(row.userAgent).toBe('U'.repeat(512));
  });

  it('stores the full bare IPv6 address, not its /64 subnet', async () => {
    await probe(admin, entry('v6-a'), { ip: '2001:db8:1:2::a', userAgent: 'UA' }).expect(204);
    await probe(admin, entry('v6-b'), { ip: '2001:db8:1:2::b', userAgent: 'UA' }).expect(204);

    const rows = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map((row) => row.ip)).toEqual(['2001:db8:1:2::a', '2001:db8:1:2::b']);
  });

  it('writes NULL actor, IP and user agent outside a request', async () => {
    await audit.log({
      action: AuditAction.ADMIN_SEED,
      entityType: AuditEntityType.ADMIN_USER,
      entityId: admin.id,
      after: { username: 'admin', password: 'x' },
    });

    const row = await prisma.auditLog.findFirstOrThrow();
    expect(row).toMatchObject({
      actorId: null,
      actorRole: null,
      ip: null,
      userAgent: null,
      before: null,
      after: { username: 'admin', password: REDACTED },
    });
  });

  it('writes inside the transaction it is given: rolled back with it, committed with it', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await audit.log(entry('rolled-back'), tx);
        throw new Error('hủy giao dịch');
      }),
    ).rejects.toThrow('hủy giao dịch');
    await expect(prisma.auditLog.count()).resolves.toBe(0);

    await prisma.$transaction(async (tx) => {
      await tx.adminUser.update({ where: { id: staff.id }, data: { phone: '0900000000' } });
      await audit.log(entry('committed'), tx);
    });
    const rows = await prisma.auditLog.findMany();
    expect(rows.map((row) => row.entityId)).toEqual(['committed']);
  });

  it('does not log login, refresh or logout', async () => {
    const login = await request(app.getHttpServer())
      .post(LOGIN_URL)
      .send({ username: 'admin', password: TEST_PASSWORD })
      .expect(200);
    const refreshed = await request(app.getHttpServer())
      .post(REFRESH_URL)
      .set('Cookie', refreshCookieHeader(refreshTokenFrom(login)))
      .expect(200);
    await request(app.getHttpServer())
      .post(LOGOUT_URL)
      .set('Cookie', refreshCookieHeader(refreshTokenFrom(refreshed)))
      .expect(204);

    await expect(prisma.auditLog.count()).resolves.toBe(0);
  });

  it('rejects the probe without a token and writes nothing', async () => {
    await request(app.getHttpServer()).post(PROBE_URL).send(entry('x')).expect(401);

    await expect(prisma.auditLog.count()).resolves.toBe(0);
  });
});
