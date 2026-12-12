import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  type ClientLoginResponse,
  type CustomerDetail,
  type CustomerDeviceItem,
  type CustomerSessionItem,
  ERROR_MESSAGES,
  ErrorCode,
  type LicensePayloadV1,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  type ClientSession,
  type Customer,
  type Device,
  SessionEndReason,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  randomFingerprint,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense } from './support/license-envelope';
import { type CreateCustomerInput, createCustomer } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** 2026-12-15 12:00 giờ VN. Đồng hồ của app chỉ đi khi test gọi `clock.advance`. */
const NOW = new Date('2026-12-15T05:00:00.000Z');
const CUSTOMERS_URL = '/api/admin/customers';

function notFoundBody() {
  return {
    error: { code: ErrorCode.NOT_FOUND, message: ERROR_MESSAGES.NOT_FOUND, details: {} },
  };
}

function devicesUrl(customerId: string, deviceId?: string): string {
  return `${CUSTOMERS_URL}/${customerId}/devices${deviceId === undefined ? '' : `/${deviceId}`}`;
}

function sessionsUrl(customerId: string, sessionId?: string): string {
  return `${CUSTOMERS_URL}/${customerId}/sessions${sessionId === undefined ? '' : `/${sessionId}`}`;
}

interface LoggedIn {
  token: string;
  fingerprint: string;
  sessionId: string;
  deviceId: string;
}

describe('/api/admin/customers/:id/devices, /sessions (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD', heartbeatIntervalMinutes: 5 });
  });

  afterAll(async () => {
    await app.close();
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);
  const asB = (): ScopeClient => actors.asStaff(actors.staffB);

  /** Khách của nhân viên A (mặc định) đăng nhập được, còn hạn 10 ngày tính từ giờ của app. */
  function customerOfA(input: Partial<CreateCustomerInput> = {}): Promise<Customer> {
    return createLoginCustomer(prisma, {
      ownerId: actors.staffA.id,
      expiresAt: new Date(clock.now().getTime() + 10 * DAY),
      ...input,
    });
  }

  /** Đăng nhập thật (Story 3.2) trên máy `fingerprint`; trả token phiên, id phiên và thiết bị. */
  async function login(
    customer: Pick<Customer, 'username'>,
    fingerprint: string,
    deviceName = 'Máy thử',
  ): Promise<LoggedIn> {
    const res = await clientLogin(app, { username: customer.username, fingerprint, deviceName });
    expect(res.status).toBe(200);
    const body = res.body as ClientLoginResponse;
    const payload = decodeLicense<LicensePayloadV1>(body.envelope);
    return {
      token: body.sessionToken,
      fingerprint,
      sessionId: payload.sessionId!,
      deviceId: payload.deviceId!,
    };
  }

  function check(loggedIn: LoggedIn): request.Test {
    return clientLicenseCall(app, 'check', {
      token: loggedIn.token,
      fingerprint: loggedIn.fingerprint,
    });
  }

  /** Thiết bị tạo thẳng qua Prisma với đủ cột hiển thị. */
  function device(
    customerId: string,
    data: Partial<Pick<Device, 'name' | 'os' | 'appVersion' | 'firstSeenAt' | 'lastSeenAt'>> & {
      revokedAt?: Date | null;
    } = {},
  ): Promise<Device> {
    return prisma.device.create({
      data: {
        customerId,
        fingerprintHash: randomFingerprint(),
        name: 'Máy thử',
        ...data,
      },
    });
  }

  /** Phiên tạo thẳng qua Prisma (token hash giả, duy nhất). */
  function session(
    customerId: string,
    deviceId: string,
    data: Partial<
      Pick<
        ClientSession,
        'ip' | 'appVersion' | 'startedAt' | 'lastHeartbeatAt' | 'endedAt' | 'endReason'
      >
    > = {},
  ): Promise<ClientSession> {
    return prisma.clientSession.create({
      data: { customerId, deviceId, tokenHash: randomFingerprint(), ...data },
    });
  }

  const deviceRow = (id: string) => prisma.device.findUniqueOrThrow({ where: { id } });
  const sessionRow = (id: string) => prisma.clientSession.findUniqueOrThrow({ where: { id } });

  /** Dòng nhật ký của `action` trên `entityId`. */
  const auditRows = (action: AuditAction, entityId: string) =>
    prisma.auditLog.findMany({ where: { action, entityId }, orderBy: { id: 'asc' } });

  /**
   * Nhật ký của một thao tác thấy ở trang Nhật ký (`GET /audit-logs?action=…`, ADMIN) và ở tab Nhật
   * ký của khách (`GET /customers/:id/audit`): đúng một dòng ở mỗi nơi; trả dòng đó.
   */
  async function visibleAudit(
    action: AuditAction,
    entityId: string,
    customer: Customer,
    owner: () => ScopeClient,
  ): Promise<AuditLogItem> {
    const all = await asAdmin()
      .get(`/api/admin/audit-logs?action=${action}&pageSize=100`)
      .expect(200);
    const listed = (all.body as Paginated<AuditLogItem>).items.filter(
      (item) => item.entityId === entityId,
    );
    expect(listed).toHaveLength(1);
    const ofCustomer = await owner()
      .get(`${CUSTOMERS_URL}/${customer.id}/audit?pageSize=100`)
      .expect(200);
    const mine = (ofCustomer.body as Paginated<AuditLogItem>).items.filter(
      (item) => item.action === action && item.entityId === entityId,
    );
    expect(mine).toEqual(listed);
    return listed[0]!;
  }

  it('requires a signed-in user', async () => {
    const customer = await customerOfA();
    const d = await device(customer.id);
    const s = await session(customer.id, d.id);
    const server = request(app.getHttpServer());
    await server.get(devicesUrl(customer.id)).expect(401);
    await server.delete(devicesUrl(customer.id, d.id)).expect(401);
    await server.get(sessionsUrl(customer.id)).expect(401);
    await server.delete(sessionsUrl(customer.id, s.id)).expect(401);
    expect(await deviceRow(d.id)).toEqual(d);
    expect(await sessionRow(s.id)).toEqual(s);
  });

  describe('GET /customers/:id/devices (TCCN 1)', () => {
    it('lists every device with its columns, the device in use first, for the owner and ADMIN', async () => {
      const k = await customerOfA({ maxDevices: 2 });
      const m0 = await device(k.id, {
        name: 'Máy cũ',
        os: null,
        appVersion: '1.0.0',
        firstSeenAt: new Date('2026-11-01T03:00:00.000Z'),
        // Lần cuối mới hơn M1: vẫn đứng sau vì đã gỡ.
        lastSeenAt: new Date('2026-12-15T04:00:00.000Z'),
        revokedAt: new Date('2026-12-15T04:30:00.000Z'),
      });
      const m1 = await device(k.id, {
        name: 'MacBook của Một',
        os: 'macOS 15.1',
        appVersion: '1.2.0',
        firstSeenAt: new Date('2026-12-01T03:00:00.000Z'),
        lastSeenAt: new Date('2026-12-14T03:00:00.000Z'),
      });
      const other = await customerOfA();
      await device(other.id, { name: 'Máy của khách khác' });

      const expected: CustomerDeviceItem[] = [
        {
          id: m1.id,
          name: 'MacBook của Một',
          os: 'macOS 15.1',
          appVersion: '1.2.0',
          firstSeenAt: '2026-12-01T03:00:00.000Z',
          lastSeenAt: '2026-12-14T03:00:00.000Z',
          revokedAt: null,
        },
        {
          id: m0.id,
          name: 'Máy cũ',
          os: null,
          appVersion: '1.0.0',
          firstSeenAt: '2026-11-01T03:00:00.000Z',
          lastSeenAt: '2026-12-15T04:00:00.000Z',
          revokedAt: '2026-12-15T04:30:00.000Z',
        },
      ];
      for (const client of [asA, asAdmin]) {
        const res = await client().get(devicesUrl(k.id.toUpperCase())).expect(200);
        expect(res.body).toEqual(expected);
      }
      const detail = await asA().get(`${CUSTOMERS_URL}/${k.id}`).expect(200);
      expect(detail.body).toMatchObject({ maxDevices: 2, activeDevices: 1 });
    });

    it('orders active devices by last seen, then revoked devices by revoke time, newest first', async () => {
      const k = await customerOfA({ maxDevices: 3 });
      const at = (iso: string) => new Date(iso);
      const oldActive = await device(k.id, { lastSeenAt: at('2026-12-10T00:00:00.000Z') });
      const newActive = await device(k.id, { lastSeenAt: at('2026-12-12T00:00:00.000Z') });
      const oldRevoked = await device(k.id, { revokedAt: at('2026-12-01T00:00:00.000Z') });
      const newRevoked = await device(k.id, { revokedAt: at('2026-12-05T00:00:00.000Z') });

      const res = await asA().get(devicesUrl(k.id)).expect(200);

      expect((res.body as CustomerDeviceItem[]).map((item) => item.id)).toEqual([
        newActive.id,
        oldActive.id,
        newRevoked.id,
        oldRevoked.id,
      ]);
    });

    it('answers an empty list for a customer without devices', async () => {
      const k = await customerOfA();
      await asA().get(devicesUrl(k.id)).expect(200).expect([]);
    });
  });

  describe('DELETE /customers/:id/devices/:deviceId (TCCN 2, 6)', () => {
    it('revokes the device, ends its session with DEVICE_REVOKED and frees the slot for a new device', async () => {
      const k = await customerOfA({ maxDevices: 1 });
      const p = await login(k, randomFingerprint(), 'Máy 1');
      await check(p).expect(200);
      // Khách khác của A có phiên đang mở: không bị đụng tới.
      const other = await customerOfA();
      const pOther = await login(other, randomFingerprint());
      clock.advance(MINUTE);
      const revokedAt = clock.now();

      const res = await asA().delete(devicesUrl(k.id, p.deviceId)).expect(204);

      expect(res.text).toBe('');
      expect(await deviceRow(p.deviceId)).toMatchObject({
        revokedAt,
        revokedById: actors.staffA.id,
      });
      expect(await sessionRow(p.sessionId)).toMatchObject({
        endedAt: revokedAt,
        endReason: SessionEndReason.DEVICE_REVOKED,
      });
      expect((await sessionRow(pOther.sessionId)).endedAt).toBeNull();
      const rejected = await check(p).expect(401);
      expect(rejected.body).toEqual({
        error: {
          code: ErrorCode.DEVICE_REVOKED,
          message: ERROR_MESSAGES.DEVICE_REVOKED,
          details: {},
        },
      });
      await check(pOther).expect(200);

      const detail = await asA().get(`${CUSTOMERS_URL}/${k.id}`).expect(200);
      expect((detail.body as CustomerDetail).activeDevices).toBe(0);
      const devices = await asA().get(devicesUrl(k.id)).expect(200);
      expect(devices.body).toEqual([
        expect.objectContaining({ id: p.deviceId, revokedAt: revokedAt.toISOString() }),
      ]);
      await asA().get(sessionsUrl(k.id)).expect(200).expect([]);

      // Suất đã trả lại: đăng nhập được từ máy M2 mới.
      clock.advance(MINUTE);
      const p2 = await login(k, randomFingerprint(), 'Máy 2');
      expect(p2.deviceId).not.toBe(p.deviceId);
      await check(p2).expect(200);

      // Nhật ký (TCCN 6): đúng một dòng, thấy ở trang Nhật ký và tab Nhật ký của khách.
      const item = await visibleAudit(AuditAction.DEVICE_REVOKE, p.deviceId, k, asA);
      expect(item).toMatchObject({
        action: AuditAction.DEVICE_REVOKE,
        entityType: AuditEntityType.DEVICE,
        entityId: p.deviceId,
        customerId: k.id,
        actorId: actors.staffA.id,
        actorRole: 'STAFF',
        before: { name: 'Máy 1', revokedAt: null, revokedById: null },
        after: {
          name: 'Máy 1',
          revokedAt: revokedAt.toISOString(),
          revokedById: actors.staffA.id,
          endedSessions: 1,
        },
      });
      const json = JSON.stringify(item);
      expect(json).not.toContain(p.token);
      expect(json).not.toMatch(/tokenHash/i);
      const { tokenHash } = await sessionRow(p.sessionId);
      expect(json).not.toContain(tokenHash);
    });

    it('ends only the open sessions of the revoked device', async () => {
      const k = await customerOfA({ maxDevices: 2 });
      const m1 = await device(k.id, { name: 'Máy 1' });
      const m2 = await device(k.id, { name: 'Máy 2' });
      const open1 = await session(k.id, m1.id);
      const ended1 = await session(k.id, m1.id, {
        endedAt: new Date('2026-12-14T00:00:00.000Z'),
        endReason: SessionEndReason.LOGOUT,
      });
      const open2 = await session(k.id, m2.id);

      await asAdmin().delete(devicesUrl(k.id, m1.id)).expect(204);

      expect(await sessionRow(open1.id)).toMatchObject({
        endedAt: clock.now(),
        endReason: SessionEndReason.DEVICE_REVOKED,
      });
      expect(await sessionRow(ended1.id)).toEqual(ended1);
      expect(await sessionRow(open2.id)).toEqual(open2);
      expect(await deviceRow(m2.id)).toEqual(m2);
      expect(await deviceRow(m1.id)).toMatchObject({
        revokedAt: clock.now(),
        revokedById: actors.admin.id,
      });
      const [row] = await auditRows(AuditAction.DEVICE_REVOKE, m1.id);
      expect(row).toMatchObject({ actorId: actors.admin.id, customerId: k.id });
      expect(row!.after).toMatchObject({ endedSessions: 1 });
    });

    it('answers 204 again for a device already revoked without changing it or logging twice', async () => {
      const k = await customerOfA();
      const m1 = await device(k.id);
      await asA().delete(devicesUrl(k.id, m1.id)).expect(204);
      const revoked = await deviceRow(m1.id);
      clock.advance(MINUTE);

      await asA().delete(devicesUrl(k.id, m1.id)).expect(204);
      await asAdmin().delete(devicesUrl(k.id, m1.id)).expect(204);

      expect(await deviceRow(m1.id)).toEqual(revoked);
      expect(await auditRows(AuditAction.DEVICE_REVOKE, m1.id)).toHaveLength(1);
    });
  });

  describe('GET /customers/:id/sessions (TCCN 3)', () => {
    it('lists only the open sessions with IP, device, start and last heartbeat', async () => {
      const k = await customerOfA({ maxDevices: 2 });
      const m1 = await device(k.id, { name: 'MacBook của Một' });
      const m2 = await device(k.id, { name: 'Máy văn phòng' });
      const open = await session(k.id, m1.id, {
        ip: '203.0.113.7',
        appVersion: '1.2.0',
        startedAt: new Date('2026-12-15T01:00:00.000Z'),
        lastHeartbeatAt: new Date('2026-12-15T04:55:00.000Z'),
      });
      await session(k.id, m1.id, {
        startedAt: new Date('2026-12-14T01:00:00.000Z'),
        endedAt: new Date('2026-12-14T02:00:00.000Z'),
        endReason: SessionEndReason.LOGOUT,
      });
      await session(k.id, m2.id, {
        startedAt: new Date('2026-12-13T01:00:00.000Z'),
        endedAt: new Date('2026-12-13T02:00:00.000Z'),
        endReason: SessionEndReason.KICKED_BY_NEW_LOGIN,
      });
      const other = await customerOfA();
      await session(other.id, (await device(other.id)).id);

      const expected: CustomerSessionItem[] = [
        {
          id: open.id,
          deviceId: m1.id,
          deviceName: 'MacBook của Một',
          ip: '203.0.113.7',
          appVersion: '1.2.0',
          startedAt: '2026-12-15T01:00:00.000Z',
          lastHeartbeatAt: '2026-12-15T04:55:00.000Z',
        },
      ];
      for (const client of [asA, asAdmin]) {
        const res = await client().get(sessionsUrl(k.id)).expect(200);
        expect(res.body).toEqual(expected);
      }
    });

    it('lists a real login with its IP and app version, and only that session after KICK_OLD', async () => {
      const k = await customerOfA({ maxDevices: 2 });
      const first = await device(k.id);
      const older = await session(k.id, first.id, {
        startedAt: new Date(clock.now().getTime() - DAY),
      });
      const p = await clientLogin(app, {
        username: k.username,
        deviceName: 'Máy mới',
        ip: '198.51.100.200',
      }).expect(200);
      const payload = decodeLicense<LicensePayloadV1>((p.body as ClientLoginResponse).envelope);

      const res = await asA().get(sessionsUrl(k.id)).expect(200);

      // KICK_OLD đã kết thúc phiên cũ: chỉ còn phiên mới.
      expect((await sessionRow(older.id)).endedAt).not.toBeNull();
      expect(res.body).toEqual([
        {
          id: payload.sessionId,
          deviceId: payload.deviceId,
          deviceName: 'Máy mới',
          ip: '198.51.100.200',
          appVersion: '1.2.0',
          startedAt: clock.now().toISOString(),
          lastHeartbeatAt: clock.now().toISOString(),
        },
      ]);
    });
  });

  describe('DELETE /customers/:id/sessions/:sessionId (TCCN 4, 6)', () => {
    it('ends the session with REVOKED_BY_ADMIN, keeps the device and lets the customer log in again on it', async () => {
      const k = await customerOfA({ maxDevices: 1 });
      const fingerprint = randomFingerprint();
      const p = await login(k, fingerprint, 'Máy 1');
      await check(p).expect(200);
      clock.advance(MINUTE);
      const endedAt = clock.now();

      const res = await asA().delete(sessionsUrl(k.id, p.sessionId)).expect(204);

      expect(res.text).toBe('');
      expect(await sessionRow(p.sessionId)).toMatchObject({
        endedAt,
        endReason: SessionEndReason.REVOKED_BY_ADMIN,
      });
      const rejected = await check(p).expect(401);
      expect(rejected.body).toEqual({
        error: {
          code: ErrorCode.SESSION_REVOKED,
          message: ERROR_MESSAGES.SESSION_REVOKED,
          details: {},
        },
      });
      await asA().get(sessionsUrl(k.id)).expect(200).expect([]);
      expect(await deviceRow(p.deviceId)).toMatchObject({ revokedAt: null, revokedById: null });
      const detail = await asA().get(`${CUSTOMERS_URL}/${k.id}`).expect(200);
      expect((detail.body as CustomerDetail).activeDevices).toBe(1);

      clock.advance(MINUTE);
      const again = await login(k, fingerprint, 'Máy 1');
      expect(again.deviceId).toBe(p.deviceId);
      await check(again).expect(200);
      expect(await prisma.device.count({ where: { customerId: k.id } })).toBe(1);

      // Nhật ký (TCCN 6): đúng một dòng, không có token hay tokenHash.
      const item = await visibleAudit(AuditAction.SESSION_REVOKE, p.sessionId, k, asA);
      expect(item).toMatchObject({
        action: AuditAction.SESSION_REVOKE,
        entityType: AuditEntityType.CLIENT_SESSION,
        entityId: p.sessionId,
        customerId: k.id,
        actorId: actors.staffA.id,
        before: { deviceId: p.deviceId, endedAt: null, endReason: null },
        after: {
          deviceId: p.deviceId,
          endedAt: endedAt.toISOString(),
          endReason: 'REVOKED_BY_ADMIN',
        },
      });
      const json = JSON.stringify(item);
      expect(json).not.toContain(p.token);
      expect(json).not.toMatch(/tokenHash/i);
      const { tokenHash } = await sessionRow(p.sessionId);
      expect(json).not.toContain(tokenHash);
    });

    it('answers 204 again for a session already ended without changing it or logging twice', async () => {
      const k = await customerOfA();
      const m1 = await device(k.id);
      const s = await session(k.id, m1.id);
      const ended = await session(k.id, m1.id, {
        endedAt: new Date('2026-12-14T00:00:00.000Z'),
        endReason: SessionEndReason.LOGOUT,
      });
      await asAdmin().delete(sessionsUrl(k.id, s.id)).expect(204);
      const kicked = await sessionRow(s.id);
      clock.advance(MINUTE);

      await asAdmin().delete(sessionsUrl(k.id, s.id)).expect(204);
      await asA().delete(sessionsUrl(k.id, s.id)).expect(204);
      await asA().delete(sessionsUrl(k.id, ended.id)).expect(204);

      expect(await sessionRow(s.id)).toEqual(kicked);
      expect(await sessionRow(ended.id)).toEqual(ended);
      expect(await auditRows(AuditAction.SESSION_REVOKE, s.id)).toHaveLength(1);
      expect(await auditRows(AuditAction.SESSION_REVOKE, ended.id)).toHaveLength(0);
    });
  });

  describe('scope (TCCN 5)', () => {
    it('answers 404 NOT_FOUND and changes nothing out of scope, across customers, for bad ids and deleted customers', async () => {
      const ka = await customerOfA();
      const kb = await createLoginCustomer(prisma, {
        ownerId: actors.staffB.id,
        expiresAt: new Date(clock.now().getTime() + 10 * DAY),
      });
      const deleted = await createCustomer(prisma, {
        ownerId: actors.staffA.id,
        deletedAt: clock.now(),
      });
      const [da, db, dd] = await Promise.all([ka, kb, deleted].map((c) => device(c.id)));
      const [sa, sb, sd] = await Promise.all([
        session(ka.id, da!.id),
        session(kb.id, db!.id),
        session(deleted.id, dd!.id),
      ]);
      const ids = [ka.id, kb.id, deleted.id];
      const snapshot = async () => ({
        devices: await prisma.device.findMany({
          where: { customerId: { in: ids } },
          orderBy: { id: 'asc' },
        }),
        sessions: await prisma.clientSession.findMany({
          where: { customerId: { in: ids } },
          orderBy: { id: 'asc' },
        }),
        audit: await prisma.auditLog.count(),
      });
      const before = await snapshot();

      const calls: [string, () => request.Test][] = [
        // B gọi bốn route với khách, thiết bị, phiên của A.
        ['B GET devices of KA', () => asB().get(devicesUrl(ka.id))],
        ['B GET sessions of KA', () => asB().get(sessionsUrl(ka.id))],
        ['B DELETE device of KA', () => asB().delete(devicesUrl(ka.id, da!.id))],
        ['B DELETE session of KA', () => asB().delete(sessionsUrl(ka.id, sa!.id))],
        // A (và ADMIN) đặt thiết bị / phiên của KB dưới đường dẫn của KA.
        ['A DELETE device of KB under KA', () => asA().delete(devicesUrl(ka.id, db!.id))],
        ['A DELETE session of KB under KA', () => asA().delete(sessionsUrl(ka.id, sb!.id))],
        ['admin DELETE device of KB under KA', () => asAdmin().delete(devicesUrl(ka.id, db!.id))],
        ['admin DELETE session of KB under KA', () => asAdmin().delete(sessionsUrl(ka.id, sb!.id))],
        // Thiết bị đặt ở route phiên và ngược lại.
        ['A DELETE device id as session', () => asA().delete(sessionsUrl(ka.id, da!.id))],
        ['A DELETE session id as device', () => asA().delete(devicesUrl(ka.id, sa!.id))],
        // id sai dạng, không tồn tại.
        ['A GET devices of a bad id', () => asA().get(devicesUrl('abc'))],
        ['A GET sessions of a bad id', () => asA().get(sessionsUrl('abc'))],
        ['A DELETE a bad device id', () => asA().delete(devicesUrl(ka.id, 'abc'))],
        ['A DELETE a bad session id', () => asA().delete(sessionsUrl(ka.id, 'abc'))],
        ['A DELETE under a bad customer id', () => asA().delete(devicesUrl('abc', da!.id))],
        ['admin DELETE an unknown device', () => asAdmin().delete(devicesUrl(ka.id, randomUUID()))],
        [
          'admin DELETE an unknown session',
          () => asAdmin().delete(sessionsUrl(ka.id, randomUUID())),
        ],
        ['admin GET devices of an unknown customer', () => asAdmin().get(devicesUrl(randomUUID()))],
        // Khách đã xóa mềm.
        ['A GET devices of a deleted customer', () => asA().get(devicesUrl(deleted.id))],
        ['admin GET sessions of a deleted customer', () => asAdmin().get(sessionsUrl(deleted.id))],
        [
          'A DELETE device of a deleted customer',
          () => asA().delete(devicesUrl(deleted.id, dd!.id)),
        ],
        [
          'admin DELETE session of a deleted customer',
          () => asAdmin().delete(sessionsUrl(deleted.id, sd!.id)),
        ],
      ];
      for (const [name, call] of calls) {
        const res = await call();
        expect({ name, status: res.status, body: res.body as unknown }).toEqual({
          name,
          status: 404,
          body: notFoundBody(),
        });
      }

      expect(await snapshot()).toEqual(before);
    });
  });
});
