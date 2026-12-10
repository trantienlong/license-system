import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  CustomerStatus,
  ERROR_MESSAGES,
  type AuditLogItem,
  type CustomerDetail,
  type CustomerList,
  type CustomerListItem,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { TEMP_PASSWORD_ALPHABET, verifyPassword } from '../src/common/auth/password';
import { endOfVnDay } from '../src/common/time/vnTime';
import { type Customer, SessionEndReason } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { CaptureStream, waitForLine } from './support/capture-stream';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import {
  type CreateCustomerInput,
  createClientSession,
  createCustomer,
  createDevice,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const CUSTOMERS_URL = '/api/admin/customers';
/** Đồng hồ đứng yên lúc đầu: 15/12/2026 12:00 giờ VN. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const TEMP_PASSWORD_PATTERN = new RegExp(`^[${TEMP_PASSWORD_ALPHABET}]{12}$`);

/** Các khóa của một dòng `AuditLogItem` (cùng dạng với `GET /audit-logs`). */
const AUDIT_ITEM_KEYS = [
  'action',
  'actor',
  'actorId',
  'actorRole',
  'after',
  'before',
  'createdAt',
  'customerId',
  'entityId',
  'entityType',
  'id',
  'ip',
  'userAgent',
];

function apiError(code: keyof typeof ERROR_MESSAGES, details: object = {}) {
  return { error: { code, message: ERROR_MESSAGES[code], details } };
}

/** Trường sai trong `details.fields` của lỗi `VALIDATION_ERROR`. */
function errorFields(resBody: unknown): string[] {
  return (
    resBody as { error: { details: { fields: { field: string }[] } } }
  ).error.details.fields.map((item) => item.field);
}

function url(id: string, suffix = ''): string {
  return `${CUSTOMERS_URL}/${id}${suffix}`;
}

describe('/api/admin/customers/:id (e2e)', () => {
  const clock = new FakeClock(NOW);
  // Log JSON của cả file, để kiểm mật khẩu tạm không bao giờ vào log.
  const stream = new CaptureStream();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  beforeAll(async () => {
    // global-setup đặt LOG_LEVEL=silent cho e2e; file này cần log ở mức info.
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
  });

  afterAll(async () => {
    await app.close();
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  /** Khách của nhân viên A (mặc định), có hạn tới 14/01/2027 (còn 30 ngày lúc NOW). */
  const customerOfA = (input: Partial<CreateCustomerInput> = {}) =>
    createCustomer(prisma, {
      ownerId: actors.staffA.id,
      createdById: actors.admin.id,
      expiresAt: endOfVnDay('2027-01-14'),
      ...input,
    });

  /** Khách có một máy và `open` phiên đang mở. */
  async function withSessions(customer: Customer, open: number) {
    const device = await createDevice(prisma, { customerId: customer.id });
    const sessions = [];
    for (let i = 0; i < open; i += 1) {
      sessions.push(
        await createClientSession(prisma, { customerId: customer.id, deviceId: device.id }),
      );
    }
    return { device, sessions };
  }

  const auditRows = (customerId: string) =>
    prisma.auditLog.findMany({ where: { customerId }, orderBy: { id: 'asc' } });

  const row = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });

  it('requires a signed-in user', async () => {
    const customer = await customerOfA();
    const server = request(app.getHttpServer());
    await server.get(url(customer.id)).expect(401);
    await server.patch(url(customer.id)).send({ fullName: 'X' }).expect(401);
    await server.delete(url(customer.id)).expect(401);
    await server.post(url(customer.id, '/lock')).send({ reason: 'X' }).expect(401);
    await server.post(url(customer.id, '/unlock')).expect(401);
    await server.post(url(customer.id, '/reset-password')).expect(401);
    await server.get(url(customer.id, '/audit')).expect(401);
    expect(await row(customer.id)).toEqual(customer);
  });

  describe('GET /customers/:id', () => {
    it('gives ADMIN the full detail and STAFF A the same without creator and owner', async () => {
      const plan = await createPlan(prisma, { name: 'Gói 1 tháng' });
      const customer = await customerOfA({
        fullName: 'Nguyễn Văn Chi Tiết',
        phone: '0901 234 567',
        email: 'chitiet@example.com',
        note: 'Khách quen',
        currentPlanId: plan.id,
        maxDevices: 2,
        expiresAt: endOfVnDay('2027-01-15'),
        firstActivatedAt: new Date('2026-12-01T03:00:00.000Z'),
        lastLoginAt: new Date('2026-12-14T03:00:00.000Z'),
      });
      await createDevice(prisma, { customerId: customer.id });
      await createDevice(prisma, { customerId: customer.id, revokedAt: NOW });

      const detail: CustomerDetail = {
        id: customer.id,
        code: customer.code,
        username: customer.username,
        fullName: 'Nguyễn Văn Chi Tiết',
        phone: '0901 234 567',
        email: 'chitiet@example.com',
        plan: { id: plan.id, name: 'Gói 1 tháng' },
        expiresAt: '2027-01-15T16:59:59.000Z',
        daysLeft: 31,
        status: CustomerStatus.ACTIVE,
        isTrial: false,
        maxDevices: 2,
        activeDevices: 1,
        lastLoginAt: '2026-12-14T03:00:00.000Z',
        createdAt: customer.createdAt.toISOString(),
        note: 'Khách quen',
        firstActivatedAt: '2026-12-01T03:00:00.000Z',
        lockedReason: null,
        lockedAt: null,
      };

      const admin = await asAdmin().get(url(customer.id));
      expect({ status: admin.status, body: admin.body as unknown }).toEqual({
        status: 200,
        body: {
          ...detail,
          createdBy: { id: actors.admin.id, fullName: actors.admin.fullName },
          owner: { id: actors.staffA.id, fullName: actors.staffA.fullName },
        },
      });

      // id viết hoa vẫn là cùng khách.
      const staff = await asA().get(url(customer.id.toUpperCase()));
      expect({ status: staff.status, body: staff.body as unknown }).toEqual({
        status: 200,
        body: detail,
      });
      expect(staff.body).not.toHaveProperty('createdBy');
      expect(staff.body).not.toHaveProperty('owner');
      expect(JSON.stringify(staff.body)).not.toContain('passwordHash');
    });
  });

  describe('out of scope', () => {
    it('answers 404 NOT_FOUND to STAFF B and for malformed, unknown or soft-deleted ids, changing nothing', async () => {
      const customer = await customerOfA({ locked: true, lockedReason: 'Nợ phí', lockedAt: NOW });
      const deleted = await customerOfA({ deletedAt: new Date('2026-12-10T00:00:00.000Z') });
      const { sessions } = await withSessions(customer, 1);
      await withSessions(deleted, 1);
      const before = await Promise.all([row(customer.id), row(deleted.id)]);
      const auditBefore = await prisma.auditLog.count();

      const cases: [string, ScopeClient, string][] = [
        ['staff B, customer of A', asB(), customer.id],
        ['malformed id', asAdmin(), 'abc'],
        ['unknown id', asAdmin(), randomUUID()],
        ['soft-deleted customer', asAdmin(), deleted.id],
      ];
      for (const [name, client, id] of cases) {
        const sent = [
          client.get(url(id)),
          client.patch(url(id)).send({ fullName: 'Tên lạ' }),
          client.delete(url(id)),
          client.post(url(id, '/lock')).send({ reason: 'Lý do lạ' }),
          client.post(url(id, '/unlock')),
          client.post(url(id, '/reset-password')),
          client.get(url(id, '/audit')),
        ];
        for (const req of sent) {
          const res = await req;
          expect({ name, status: res.status, body: res.body as unknown }).toEqual({
            name,
            status: 404,
            body: apiError('NOT_FOUND'),
          });
        }
      }

      expect(await Promise.all([row(customer.id), row(deleted.id)])).toEqual(before);
      expect(await prisma.auditLog.count()).toBe(auditBefore);
      const session = await prisma.clientSession.findUniqueOrThrow({
        where: { id: sessions[0]!.id },
      });
      expect(session).toMatchObject({ endedAt: null, endReason: null });
    });
  });

  describe('PATCH /customers/:id', () => {
    it('saves the allowed fields, lowercases the username, empties the email and audits only the changes', async () => {
      const customer = await customerOfA({
        fullName: 'Tên cũ',
        phone: '0901 000 000',
        email: 'cu@example.com',
        note: null,
        maxDevices: 1,
      });

      const res = await asA().patch(url(customer.id)).send({
        fullName: 'Tên mới',
        username: 'Khach.Moi',
        phone: '0909 000 111',
        email: '',
        note: 'Ghi chú mới',
        maxDevices: 3,
      });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 200,
        body: expect.objectContaining({
          id: customer.id,
          fullName: 'Tên mới',
          username: 'khach.moi',
          phone: '0909 000 111',
          email: null,
          note: 'Ghi chú mới',
          maxDevices: 3,
          status: CustomerStatus.ACTIVE,
        }) as object,
      });
      expect(res.body).not.toHaveProperty('createdBy');

      const saved = await row(customer.id);
      expect(saved).toMatchObject({
        fullName: 'Tên mới',
        username: 'khach.moi',
        phone: '0909 000 111',
        email: null,
        note: 'Ghi chú mới',
        maxDevices: 3,
        code: customer.code,
        createdById: customer.createdById,
        ownerId: customer.ownerId,
        expiresAt: customer.expiresAt,
        passwordHash: customer.passwordHash,
      });

      const logs = await auditRows(customer.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.CUSTOMER_UPDATE,
        entityType: AuditEntityType.CUSTOMER,
        entityId: customer.id,
        customerId: customer.id,
        actorId: actors.staffA.id,
        before: {
          fullName: 'Tên cũ',
          username: customer.username,
          phone: '0901 000 000',
          email: 'cu@example.com',
          note: null,
          maxDevices: 1,
        },
        after: {
          fullName: 'Tên mới',
          username: 'khach.moi',
          phone: '0909 000 111',
          email: null,
          note: 'Ghi chú mới',
          maxDevices: 3,
        },
      });

      // Giá trị mới hiện ở chi tiết (tab Thông tin).
      const detail = await asA().get(url(customer.id)).expect(200);
      expect(detail.body).toMatchObject({ fullName: 'Tên mới', username: 'khach.moi' });

      // Chỉ đổi một trường thì nhật ký chỉ có trường đó.
      await asAdmin().patch(url(customer.id)).send({ note: '', maxDevices: 3 }).expect(200);
      const second = (await auditRows(customer.id))[1];
      expect([second?.before, second?.after]).toEqual([{ note: 'Ghi chú mới' }, { note: null }]);
    });

    it('changes nothing and audits nothing for an empty body or the current values', async () => {
      const customer = await customerOfA({
        username: 'khach.giu.nguyen',
        phone: '0901 111 222',
        email: 'giu@example.com',
        note: 'Ghi chú',
        maxDevices: 2,
      });

      const empty = await asA().patch(url(customer.id)).send({});
      expect(empty.status).toBe(200);
      expect(empty.body).toMatchObject({
        fullName: customer.fullName,
        username: 'khach.giu.nguyen',
      });

      await asA()
        .patch(url(customer.id))
        .send({
          fullName: ` ${customer.fullName} `,
          username: 'KHACH.Giu.Nguyen',
          phone: '0901 111 222',
          email: 'giu@example.com',
          note: 'Ghi chú',
          maxDevices: 2,
        })
        .expect(200);

      expect(await row(customer.id)).toEqual(customer);
      expect(await auditRows(customer.id)).toHaveLength(0);
    });

    it.each<[string, Record<string, unknown>]>([
      ['code', { code: 'KH999999' }],
      ['createdById', { createdById: randomUUID() }],
      ['ownerId', { ownerId: randomUUID() }],
      ['expiresAt', { expiresAt: '2030-01-01T00:00:00.000Z' }],
      ['password', { password: 'Mat-khau-moi-1' }],
      ['an allowed field next to ownerId', { fullName: 'X', ownerId: randomUUID() }],
    ])('answers 400 VALIDATION_ERROR for %s without writing', async (_name, sent) => {
      const customer = await customerOfA();
      const auditBefore = await prisma.auditLog.count();

      const res = await asAdmin().patch(url(customer.id)).send(sent).expect(400);

      expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
      expect(await row(customer.id)).toEqual(customer);
      expect(await prisma.auditLog.count()).toBe(auditBefore);
    });

    it('answers 409 USERNAME_TAKEN for a live username in any case, but takes a soft-deleted one', async () => {
      const customer = await customerOfA();
      // Khách chưa xóa của nhân viên khác: username vẫn bị chiếm (duy nhất trên mọi khách).
      await createCustomer(prisma, { ownerId: actors.staffB.id, username: 'khach.da.co' });
      await createCustomer(prisma, {
        ownerId: actors.staffB.id,
        username: 'khach.da.xoa',
        deletedAt: NOW,
      });

      const taken = await asA().patch(url(customer.id)).send({ username: 'KHACH.DA.CO' });
      expect({ status: taken.status, body: taken.body as unknown }).toEqual({
        status: 409,
        body: apiError('USERNAME_TAKEN'),
      });
      expect(await row(customer.id)).toEqual(customer);
      expect(await auditRows(customer.id)).toHaveLength(0);

      const reused = await asA().patch(url(customer.id)).send({ username: 'khach.da.xoa' });
      expect(reused.status).toBe(200);
      expect((reused.body as CustomerDetail).username).toBe('khach.da.xoa');
    });
  });

  describe('POST /customers/:id/lock and /unlock', () => {
    it('locks with a trimmed reason, keeps the session open, and locks again with a new reason', async () => {
      const customer = await customerOfA();
      const { sessions } = await withSessions(customer, 1);

      const res = await asA().post(url(customer.id, '/lock')).send({ reason: '  Nợ phí  ' });
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 200,
        body: expect.objectContaining({
          status: CustomerStatus.LOCKED,
          lockedReason: 'Nợ phí',
          lockedAt: NOW.toISOString(),
        }) as object,
      });
      expect(await row(customer.id)).toMatchObject({
        locked: true,
        lockedReason: 'Nợ phí',
        lockedAt: NOW,
        expiresAt: customer.expiresAt,
      });
      const session = await prisma.clientSession.findUniqueOrThrow({
        where: { id: sessions[0]!.id },
      });
      expect(session).toMatchObject({ endedAt: null, endReason: null });

      const later = new Date(NOW.getTime() + 60_000);
      clock.advance(60_000);
      try {
        const again = await asAdmin()
          .post(url(customer.id, '/lock'))
          .send({ reason: 'Lý do mới' })
          .expect(200);
        expect(again.body).toMatchObject({
          status: CustomerStatus.LOCKED,
          lockedReason: 'Lý do mới',
          lockedAt: later.toISOString(),
        });
      } finally {
        clock.advance(-60_000);
      }

      const logs = await auditRows(customer.id);
      expect(logs.map((log) => [log.action, log.entityId, log.before, log.after])).toEqual([
        [
          AuditAction.CUSTOMER_LOCK,
          customer.id,
          { locked: false, lockedReason: null, lockedAt: null },
          { locked: true, lockedReason: 'Nợ phí', lockedAt: NOW.toISOString() },
        ],
        [
          AuditAction.CUSTOMER_LOCK,
          customer.id,
          { locked: true, lockedReason: 'Nợ phí', lockedAt: NOW.toISOString() },
          { locked: true, lockedReason: 'Lý do mới', lockedAt: later.toISOString() },
        ],
      ]);
    });

    it.each<[string, Record<string, unknown> | undefined]>([
      ['no body', undefined],
      ['an empty body', {}],
      ['an empty reason', { reason: '' }],
      ['a reason of spaces', { reason: '   ' }],
      ['a reason over 500 characters', { reason: 'a'.repeat(501) }],
    ])('answers 400 VALIDATION_ERROR on reason for %s without locking', async (_name, sent) => {
      const customer = await customerOfA();

      const req = asA().post(url(customer.id, '/lock'));
      const res = await (sent === undefined ? req : req.send(sent)).expect(400);

      expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
      expect(errorFields(res.body)).toEqual(['reason']);
      expect(await row(customer.id)).toEqual(customer);
      expect(await auditRows(customer.id)).toHaveLength(0);
    });

    it('unlocks back to the status by expiry, then unlocking again writes nothing', async () => {
      const lockedAt = new Date('2026-12-10T00:00:00.000Z');
      const customer = await customerOfA({ locked: true, lockedReason: 'Nợ phí', lockedAt });

      const res = await asA().post(url(customer.id, '/unlock'));
      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 200,
        body: expect.objectContaining({
          status: CustomerStatus.ACTIVE,
          daysLeft: 30,
          lockedReason: null,
          lockedAt: null,
        }) as object,
      });
      expect(await row(customer.id)).toMatchObject({
        locked: false,
        lockedReason: null,
        lockedAt: null,
      });
      const unlocked = await row(customer.id);

      const again = await asA().post(url(customer.id, '/unlock')).expect(200);
      expect(again.body).toMatchObject({ status: CustomerStatus.ACTIVE, lockedReason: null });
      expect(await row(customer.id)).toEqual(unlocked);

      const logs = await auditRows(customer.id);
      expect(logs.map((log) => [log.action, log.before, log.after])).toEqual([
        [
          AuditAction.CUSTOMER_UNLOCK,
          { locked: true, lockedReason: 'Nợ phí', lockedAt: lockedAt.toISOString() },
          { locked: false, lockedReason: null, lockedAt: null },
        ],
      ]);
    });
  });

  describe('POST /customers/:id/reset-password', () => {
    it('returns a one-time temporary password, forces a change and ends only the open sessions of the customer', async () => {
      const customer = await customerOfA();
      const { device, sessions } = await withSessions(customer, 2);
      const loggedOutAt = new Date('2026-12-14T00:00:00.000Z');
      const loggedOut = await createClientSession(prisma, {
        customerId: customer.id,
        deviceId: device.id,
        endedAt: loggedOutAt,
        endReason: SessionEndReason.LOGOUT,
      });
      const other = await customerOfA();
      const { sessions: otherSessions } = await withSessions(other, 1);

      const res = await asA().post(url(customer.id, '/reset-password'));
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object)).toEqual(['tempPassword']);
      const { tempPassword } = res.body as { tempPassword: string };
      expect(tempPassword).toMatch(TEMP_PASSWORD_PATTERN);

      const saved = await row(customer.id);
      expect(saved.mustChangePassword).toBe(true);
      expect(saved.passwordHash).toMatch(/^\$argon2id\$/);
      expect(await verifyPassword(saved.passwordHash, tempPassword)).toBe(true);
      expect(saved).toMatchObject({
        expiresAt: customer.expiresAt,
        locked: false,
        deletedAt: null,
      });

      const ended = await prisma.clientSession.findMany({
        where: { id: { in: sessions.map((session) => session.id) } },
      });
      expect(ended.map((session) => [session.endedAt, session.endReason])).toEqual([
        [NOW, SessionEndReason.PASSWORD_RESET],
        [NOW, SessionEndReason.PASSWORD_RESET],
      ]);
      expect(await prisma.clientSession.findUniqueOrThrow({ where: { id: loggedOut.id } })).toEqual(
        loggedOut,
      );
      expect(
        await prisma.clientSession.findUniqueOrThrow({ where: { id: otherSessions[0]!.id } }),
      ).toEqual(otherSessions[0]);

      const logs = await auditRows(customer.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: AuditAction.CUSTOMER_PASSWORD_RESET,
        entityType: AuditEntityType.CUSTOMER,
        entityId: customer.id,
        customerId: customer.id,
        before: { mustChangePassword: false },
        after: { mustChangePassword: true, endedSessions: 2 },
      });

      // Mật khẩu tạm không có trong nhật ký, trong log JSON, hay ở endpoint nào khác.
      const allLogs = await prisma.auditLog.findMany();
      expect(
        JSON.stringify(allLogs, (_key, value: unknown) =>
          typeof value === 'bigint' ? value.toString() : value,
        ),
      ).not.toContain(tempPassword);
      const requestId = res.headers['x-request-id'];
      await waitForLine(stream, (line) => line.requestId === requestId);
      for (const raw of stream.rawLines()) {
        expect(raw).not.toContain(tempPassword);
      }
      const detail = await asA().get(url(customer.id)).expect(200);
      expect(JSON.stringify(detail.body)).not.toContain(tempPassword);
      const audit = await asA().get(url(customer.id, '/audit')).expect(200);
      expect(JSON.stringify(audit.body)).not.toContain(tempPassword);
    });
  });

  describe('DELETE /customers/:id', () => {
    it('soft-deletes, hides from the list and the detail, keeps sessions and frees the username', async () => {
      const customer = await customerOfA({ username: 'khach.se.xoa' });
      const { sessions } = await withSessions(customer, 1);

      const res = await asA().delete(url(customer.id));
      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      expect(await row(customer.id)).toMatchObject({ deletedAt: NOW, locked: false });
      const list = await asA().get(CUSTOMERS_URL).query({ pageSize: '100' }).expect(200);
      expect((list.body as CustomerList).items.map((item) => item.id)).not.toContain(customer.id);
      await asA().get(url(customer.id)).expect(404).expect(apiError('NOT_FOUND'));
      await asAdmin().get(url(customer.id)).expect(404);
      const session = await prisma.clientSession.findUniqueOrThrow({
        where: { id: sessions[0]!.id },
      });
      expect(session).toMatchObject({ endedAt: null, endReason: null });

      const logs = await auditRows(customer.id);
      expect(logs.map((log) => [log.action, log.entityId, log.before, log.after])).toEqual([
        [
          AuditAction.CUSTOMER_DELETE,
          customer.id,
          { deletedAt: null },
          { deletedAt: NOW.toISOString() },
        ],
      ]);

      const created = await asA()
        .post(CUSTOMERS_URL)
        .send({ fullName: 'Khách mới', username: 'khach.se.xoa', password: 'Mat-khau-1' });
      expect(created.status).toBe(201);
      expect((created.body as CustomerListItem).username).toBe('khach.se.xoa');
    });
  });

  describe('audit rows of TCCN 2 to 5', () => {
    it('adds exactly one audit row with the customer id for each valid operation', async () => {
      const customer = await customerOfA();
      const operations: [AuditAction, () => Promise<unknown>][] = [
        [
          AuditAction.CUSTOMER_UPDATE,
          () => asA().patch(url(customer.id)).send({ fullName: 'Đổi tên' }).expect(200),
        ],
        [
          AuditAction.CUSTOMER_LOCK,
          () => asA().post(url(customer.id, '/lock')).send({ reason: 'Nợ' }).expect(200),
        ],
        [AuditAction.CUSTOMER_UNLOCK, () => asA().post(url(customer.id, '/unlock')).expect(200)],
        [
          AuditAction.CUSTOMER_PASSWORD_RESET,
          () => asA().post(url(customer.id, '/reset-password')).expect(200),
        ],
        [AuditAction.CUSTOMER_DELETE, () => asA().delete(url(customer.id)).expect(204)],
      ];
      for (const [action, run] of operations) {
        const before = await prisma.auditLog.count();
        await run();
        expect(await prisma.auditLog.count()).toBe(before + 1);
        const [last] = await prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 1 });
        expect({
          action: last?.action,
          entityId: last?.entityId,
          customerId: last?.customerId,
        }).toEqual({
          action,
          entityId: customer.id,
          customerId: customer.id,
        });
      }
    });
  });

  describe('GET /customers/:id/audit', () => {
    it('lists only the rows of the customer, newest first, paginated, for STAFF A and ADMIN', async () => {
      const created = await asA()
        .post(CUSTOMERS_URL)
        .send({ fullName: 'Khách có nhật ký', username: 'khach.nhat.ky', password: 'Mat-khau-1' })
        .expect(201);
      const id = (created.body as CustomerListItem).id;
      await asA().patch(url(id)).send({ fullName: 'Khách có nhật ký mới' }).expect(200);
      await asA().post(url(id, '/lock')).send({ reason: 'Nợ phí' }).expect(200);
      await asA().post(url(id, '/reset-password')).expect(200);
      // Khách khác cũng có thao tác.
      const other = await customerOfA();
      await asA().patch(url(other.id)).send({ fullName: 'Khách khác' }).expect(200);
      await asA().post(url(other.id, '/lock')).send({ reason: 'Khác' }).expect(200);

      const first = await asA().get(url(id, '/audit')).query({ page: '1', pageSize: '2' });
      expect(first.status).toBe(200);
      const page1 = first.body as Paginated<AuditLogItem>;
      expect({ total: page1.total, page: page1.page, pageSize: page1.pageSize }).toEqual({
        total: 4,
        page: 1,
        pageSize: 2,
      });
      expect(page1.items.map((item) => item.action)).toEqual([
        AuditAction.CUSTOMER_PASSWORD_RESET,
        AuditAction.CUSTOMER_LOCK,
      ]);
      for (const item of page1.items) {
        expect(Object.keys(item).sort()).toEqual(AUDIT_ITEM_KEYS);
        expect(item).toMatchObject({
          customerId: id,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          actorId: actors.staffA.id,
          actor: {
            id: actors.staffA.id,
            username: actors.staffA.username,
            fullName: actors.staffA.fullName,
          },
        });
      }

      const second = await asAdmin().get(url(id, '/audit')).query({ page: '2', pageSize: '2' });
      expect(second.status).toBe(200);
      const page2 = second.body as Paginated<AuditLogItem>;
      expect(page2.total).toBe(4);
      expect(page2.items.map((item) => item.action)).toEqual([
        AuditAction.CUSTOMER_UPDATE,
        AuditAction.CUSTOMER_CREATE,
      ]);
      const ids = [...page1.items, ...page2.items].map((item) => Number(item.id));
      expect(ids).toEqual([...ids].sort((a, b) => b - a));

      // Mặc định trang 1, 20 dòng.
      const all = await asA().get(url(id, '/audit')).expect(200);
      expect(all.body).toMatchObject({ total: 4, page: 1, pageSize: 20 });

      // STAFF vẫn không đọc được nhật ký chung; nhật ký chung không nhận bộ lọc `customerId`.
      await asA().get('/api/admin/audit-logs').expect(403).expect(apiError('FORBIDDEN'));
      const everything = await asAdmin().get('/api/admin/audit-logs').expect(200);
      const withCustomerId = await asAdmin()
        .get('/api/admin/audit-logs')
        .query({ customerId: id })
        .expect(200);
      expect((withCustomerId.body as Paginated<AuditLogItem>).total).toBe(
        (everything.body as Paginated<AuditLogItem>).total,
      );
      expect((everything.body as Paginated<AuditLogItem>).total).toBeGreaterThan(4);
    });

    it('answers 400 VALIDATION_ERROR for pageSize over 100', async () => {
      const customer = await customerOfA();
      const res = await asA()
        .get(url(customer.id, '/audit'))
        .query({ pageSize: '101' })
        .expect(400);
      expect(errorFields(res.body)).toEqual(['pageSize']);
    });
  });
});
