import {
  AuditAction,
  AuditEntityType,
  ErrorCode,
  NotificationEvent,
  type NotificationItem,
} from '@license-system/shared';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import { type AdminUser, AdminRole, NotificationType } from '../src/generated/prisma/client';
import { NotificationsGateway, userRoom } from '../src/modules/notifications/notifications.gateway';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  LOGIN_URL,
  REFRESH_URL,
  refreshCookieHeader,
  refreshTokenFrom,
} from './support/admin-auth';
import { type CreateAdminUserInput, TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';
import {
  type TestSocket,
  baseUrlOf,
  closeAll,
  connectSocket,
  rejectionCode,
  settle,
  waitForEvents,
} from './support/socket-client';

const STAFF_URL = '/api/admin/staff';
const NOTIFICATIONS_URL = '/api/admin/notifications';
/** Đồng hồ đứng yên: cache 30 giây của guard không tự hết hạn giữa các bước. */
const NOW = new Date('2026-12-15T05:00:00Z');

/*
 * Story 5.2: gateway Socket.IO `/ws` (TCCN 1, 2, sự kiện count của TCCN 3, TCCN 9). App lắng nghe
 * cổng thật (`listen(0)`) vì client Socket.IO cần kết nối TCP; request HTTP dùng cùng server.
 */
describe('Notifications WebSocket (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: AccessTokenService;
  let gateway: NotificationsGateway;
  let notifications: NotificationsService;
  let baseUrl: string;
  let admin: AdminUser;
  let counter = 0;
  /** Socket mở trong một test, đóng sau test. */
  const open: TestSocket[] = [];

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    baseUrl = baseUrlOf(app);
    prisma = app.get(PrismaService);
    tokens = app.get(AccessTokenService);
    gateway = app.get(NotificationsGateway);
    notifications = app.get(NotificationsService);
    admin = await createAdminUser(prisma, {
      username: 'admin',
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên',
    });
  });

  afterEach(() => {
    closeAll(open.splice(0));
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();
  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens.sign(admin.id)}`);

  async function newStaff(input: Partial<CreateAdminUserInput> = {}): Promise<AdminUser> {
    counter += 1;
    return createAdminUser(prisma, {
      username: `ws${counter}`,
      fullName: `Nhân viên ${counter}`,
      ...input,
    });
  }

  /** Kết nối bằng access token còn hạn của `user`; socket được đóng sau test. */
  async function connectAs(user: Pick<AdminUser, 'id'>): Promise<TestSocket> {
    const socket = await connectSocket(baseUrl, tokens.sign(user.id));
    open.push(socket);
    return socket;
  }

  async function roomSize(userId: string): Promise<number> {
    return (await gateway.server.in(userRoom(userId)).fetchSockets()).length;
  }

  function notificationData(recipientId: string, key: string, customerId: string | null = null) {
    return {
      recipientId,
      type: NotificationType.SYSTEM,
      customerId,
      title: `Thông báo ${key}`,
      body: `Nội dung ${key}`,
      dedupeKey: `TEST:${key}`,
    };
  }

  describe('handshake (TCCN 1)', () => {
    it('rejects six handshakes with their codes and accepts an active user into its room only', async () => {
      const [a, c, e, f] = await Promise.all([
        newStaff(),
        newStaff({ isActive: false }),
        newStaff({ deletedAt: new Date('2026-12-01T00:00:00Z') }),
        newStaff({ mustChangePassword: true }),
      ]);
      const nowSeconds = Math.floor(NOW.getTime() / 1000);
      const secret = app.get<symbol, Env>(ENV).JWT_ACCESS_SECRET;
      const forged = new JwtService({ secret: 'another-secret-of-at-least-32-characters' }).sign({
        sub: a.id,
        iat: nowSeconds,
        exp: nowSeconds + 900,
      });
      const expired = new JwtService({ secret }).sign({
        sub: a.id,
        iat: nowSeconds - 900,
        exp: nowSeconds - 1,
      });

      const codes = [
        await rejectionCode(baseUrl),
        await rejectionCode(baseUrl, forged),
        await rejectionCode(baseUrl, expired),
        await rejectionCode(baseUrl, tokens.sign(c.id)),
        await rejectionCode(baseUrl, tokens.sign(e.id)),
        await rejectionCode(baseUrl, tokens.sign(f.id)),
      ];
      expect(codes).toEqual([
        ErrorCode.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        ErrorCode.UNAUTHORIZED,
        ErrorCode.ACCOUNT_DISABLED,
        ErrorCode.ACCOUNT_DISABLED,
        ErrorCode.MUST_CHANGE_PASSWORD,
      ]);
      for (const user of [c, e, f]) {
        expect(await roomSize(user.id)).toBe(0);
      }

      const socketA = await connectAs(a);
      const sockets = await gateway.server.fetchSockets();
      expect(sockets).toHaveLength(1);
      expect(sockets[0]?.id).toBe(socketA.socket.id);
      expect([...(sockets[0]?.rooms ?? [])].sort()).toEqual(
        [socketA.socket.id, userRoom(a.id)].sort(),
      );
      expect(sockets[0]?.data).toEqual({ userId: a.id });
    });

    it('answers the polling handshake with CORS only for ADMIN_ORIGIN', async () => {
      const adminOrigin = app.get<symbol, Env>(ENV).ADMIN_ORIGIN;
      const allowed = await request(server())
        .get('/ws/?EIO=4&transport=polling')
        .set('Origin', adminOrigin)
        .expect(200);
      expect(allowed.headers['access-control-allow-origin']).toBe(adminOrigin);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const denied = await request(server())
        .get('/ws/?EIO=4&transport=polling')
        .set('Origin', 'https://evil.example');
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('push (TCCN 2)', () => {
    it('sends notification:new then notification:count to every socket of the recipient only', async () => {
      const [a, b] = await Promise.all([newStaff(), newStaff()]);
      const customer = await createCustomer(prisma, { ownerId: a.id, fullName: 'Khách của A' });
      // A đã có một thông báo chưa đọc từ trước.
      await prisma.notification.create({ data: notificationData(a.id, 'push-old') });
      const [a1, a2, b1] = await Promise.all([connectAs(a), connectAs(a), connectAs(b)]);

      const rows = await prisma.$transaction((tx) =>
        notifications.create(tx, [notificationData(a.id, 'push-new', customer.id)]),
      );
      expect(rows).toHaveLength(1);
      await notifications.publish(rows);

      const saved = await prisma.notification.findUniqueOrThrow({ where: { id: rows[0]!.id } });
      const expected: NotificationItem = {
        id: saved.id,
        type: 'SYSTEM',
        title: 'Thông báo push-new',
        body: 'Nội dung push-new',
        customerId: customer.id,
        orderId: null,
        customer: { id: customer.id, code: customer.code, fullName: 'Khách của A' },
        readAt: null,
        createdAt: saved.createdAt.toISOString(),
      };
      for (const socket of [a1, a2]) {
        expect(await waitForEvents(socket, 2)).toEqual([
          { event: NotificationEvent.NEW, payload: { notification: expected } },
          { event: NotificationEvent.COUNT, payload: { unread: 2 } },
        ]);
      }
      await settle();
      expect(a1.events).toHaveLength(2);
      expect(b1.events).toEqual([]);
    });

    it('returns and pushes only the rows really inserted, skipping a duplicate dedupeKey', async () => {
      const a = await newStaff();
      const socket = await connectAs(a);
      const first = await notifications.create(prisma, [notificationData(a.id, 'dup')]);
      expect(first).toHaveLength(1);

      const again = await notifications.create(prisma, [
        notificationData(a.id, 'dup'),
        notificationData(a.id, 'dup-2'),
      ]);
      expect(again).toHaveLength(1);
      expect(again[0]?.id).not.toBe(first[0]?.id);
      await notifications.publish(again);

      const events = await waitForEvents(socket, 2);
      expect(events.map((event) => event.event)).toEqual([
        NotificationEvent.NEW,
        NotificationEvent.COUNT,
      ]);
      expect(events[0]?.payload).toMatchObject({ notification: { title: 'Thông báo dup-2' } });
      expect(events[1]?.payload).toEqual({ unread: 2 });
    });
  });

  describe('count events (TCCN 3)', () => {
    it('emits notification:count to every socket of the caller only when the count changes', async () => {
      const [a, b] = await Promise.all([newStaff(), newStaff()]);
      const created = await Promise.all(
        ['c1', 'c2', 'c3'].map((key) =>
          prisma.notification.create({ data: notificationData(a.id, key) }),
        ),
      );
      const [a1, a2, b1] = await Promise.all([connectAs(a), connectAs(a), connectAs(b)]);
      const asA = (req: request.Test) => req.set('Authorization', `Bearer ${tokens.sign(a.id)}`);

      await asA(request(server()).post(`${NOTIFICATIONS_URL}/${created[0]!.id}/read`))
        .expect(200)
        .expect({ unread: 2 });
      for (const socket of [a1, a2]) {
        expect(await waitForEvents(socket, 1)).toEqual([
          { event: NotificationEvent.COUNT, payload: { unread: 2 } },
        ]);
      }

      // Đọc lại: số không đổi nên không phát.
      await asA(request(server()).post(`${NOTIFICATIONS_URL}/${created[0]!.id}/read`))
        .expect(200)
        .expect({ unread: 2 });
      await settle();
      expect(a1.events).toHaveLength(1);

      await asA(request(server()).post(`${NOTIFICATIONS_URL}/read-all`))
        .expect(200)
        .expect({ unread: 0 });
      for (const socket of [a1, a2]) {
        expect((await waitForEvents(socket, 2))[1]).toEqual({
          event: NotificationEvent.COUNT,
          payload: { unread: 0 },
        });
      }
      await settle();
      expect(b1.events).toEqual([]);
    });
  });

  describe('staff disabled or deleted (TCCN 9)', () => {
    it('disconnects every socket of a deactivated and a deleted staff before the response, and rejects them again', async () => {
      const [a, e, other] = await Promise.all([newStaff(), newStaff(), newStaff()]);
      const login = await request(server())
        .post(LOGIN_URL)
        .set('X-Forwarded-For', '198.51.100.90')
        .send({ username: a.username, password: TEST_PASSWORD })
        .expect(200);
      const refreshToken = refreshTokenFrom(login);
      const tokenA = tokens.sign(a.id);
      const tokenE = tokens.sign(e.id);
      const [a1, a2, e1, e2, o1] = await Promise.all([
        connectAs(a),
        connectAs(a),
        connectAs(e),
        connectAs(e),
        connectAs(other),
      ]);
      expect(await roomSize(a.id)).toBe(2);
      expect(await roomSize(e.id)).toBe(2);

      const patched = await asAdmin(request(server()).patch(`${STAFF_URL}/${a.id}`))
        .send({ isActive: false })
        .expect(200);
      expect(await roomSize(a.id)).toBe(0);
      expect(patched.body).toMatchObject({ id: a.id, isActive: false });

      await asAdmin(request(server()).delete(`${STAFF_URL}/${e.id}`)).expect(204);
      expect(await roomSize(e.id)).toBe(0);

      for (const socket of [a1, a2, e1, e2]) {
        await expect(socket.disconnected).resolves.toBe('io server disconnect');
      }
      // Kết nối lại bằng access token còn hạn: bị từ chối.
      expect(await rejectionCode(baseUrl, tokenA)).toBe(ErrorCode.ACCOUNT_DISABLED);
      expect(await rejectionCode(baseUrl, tokenE)).toBe(ErrorCode.ACCOUNT_DISABLED);
      // Web của A làm mới token: bị từ chối (refresh token đã thu hồi).
      await request(server())
        .post(REFRESH_URL)
        .set('Cookie', refreshCookieHeader(refreshToken))
        .expect(401);

      // Socket của người khác vẫn mở.
      expect(o1.socket.connected).toBe(true);
      expect(o1.disconnectReason).toBeUndefined();
      expect(await roomSize(other.id)).toBe(1);

      // Kết quả và nhật ký của Story 1.10 không đổi.
      const logs = await prisma.auditLog.findMany({
        where: { entityType: AuditEntityType.ADMIN_USER, entityId: { in: [a.id, e.id] } },
        orderBy: { id: 'asc' },
      });
      expect(logs.map((log) => [log.entityId, log.action])).toEqual([
        [a.id, AuditAction.STAFF_DEACTIVATE],
        [e.id, AuditAction.STAFF_DELETE],
      ]);
    });

    it('keeps the sockets open when PATCH does not deactivate', async () => {
      const a = await newStaff();
      const [a1, a2] = await Promise.all([connectAs(a), connectAs(a)]);

      await asAdmin(request(server()).patch(`${STAFF_URL}/${a.id}`))
        .send({ fullName: 'Tên mới' })
        .expect(200);
      await asAdmin(request(server()).post(`${STAFF_URL}/${a.id}/reset-password`)).expect(200);
      await settle();

      expect(await roomSize(a.id)).toBe(2);
      expect([a1, a2].map((socket) => socket.socket.connected)).toEqual([true, true]);
      expect([a1, a2].map((socket) => socket.disconnectReason)).toEqual([undefined, undefined]);
    });
  });
});
