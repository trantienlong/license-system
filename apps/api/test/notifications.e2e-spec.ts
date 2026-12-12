import { randomUUID } from 'node:crypto';
import {
  DEFAULT_PAGE_SIZE,
  ERROR_MESSAGES,
  ErrorCode,
  type NotificationItem,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import {
  type AdminUser,
  AdminRole,
  type Notification,
  NotificationType,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';

const URL = '/api/admin/notifications';
const NOW = new Date('2026-12-15T05:00:00Z');
const MINUTE = 60_000;

const NOT_FOUND = {
  error: { code: ErrorCode.NOT_FOUND, message: ERROR_MESSAGES.NOT_FOUND, details: {} },
};

/*
 * Story 5.2 qua HTTP: danh sách, số chưa đọc, đánh dấu đã đọc của chính mình (TCCN 3), thông báo của
 * người khác (TCCN 4), thông báo về khách đã ra khỏi phạm vi (TCCN 5). Sự kiện realtime ở
 * notifications-socket.e2e-spec.ts.
 */
describe('/api/admin/notifications (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: AccessTokenService;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    tokens = app.get(AccessTokenService);
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (user: Pick<AdminUser, 'id'>) => {
    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${tokens.sign(user.id)}`);
    return {
      get: (url: string) => auth(request(app.getHttpServer()).get(url)),
      post: (url: string) => auth(request(app.getHttpServer()).post(url)),
      delete: (url: string) => auth(request(app.getHttpServer()).delete(url)),
    };
  };

  async function newUser(role: AdminRole = AdminRole.STAFF): Promise<AdminUser> {
    counter += 1;
    return createAdminUser(prisma, { username: `nt${counter}`, role });
  }

  /** Thông báo của `recipientId` (mặc định loại `SYSTEM`), tạo `minutesAgo` phút trước giờ của clock. */
  function notify(
    recipientId: string,
    minutesAgo: number,
    extra: { customerId?: string | null; readAt?: Date | null; type?: NotificationType } = {},
  ): Promise<Notification> {
    counter += 1;
    return prisma.notification.create({
      data: {
        recipientId,
        type: NotificationType.SYSTEM,
        title: `Thông báo ${counter}`,
        body: `Nội dung ${counter}`,
        dedupeKey: `TEST:${counter}`,
        createdAt: new Date(NOW.getTime() - minutesAgo * MINUTE),
        ...extra,
      },
    });
  }

  async function listOf(user: AdminUser, query = ''): Promise<Paginated<NotificationItem>> {
    const res = await as(user).get(`${URL}${query}`).expect(200);
    return res.body as Paginated<NotificationItem>;
  }

  describe('own notifications (TCCN 3)', () => {
    it('lists, counts and marks read only the caller’s notifications', async () => {
      const [a, b] = await Promise.all([newUser(), newUser()]);
      // 12 thông báo của A, cách nhau 1 phút (mới nhất: 1 phút trước); 3 cái cũ nhất đã đọc.
      const read = new Date(NOW.getTime() - 30 * MINUTE);
      const own: Notification[] = [];
      for (let i = 12; i >= 1; i -= 1) {
        own.push(await notify(a.id, i, { readAt: i >= 10 ? read : null }));
      }
      const others = await Promise.all([notify(b.id, 0), notify(b.id, 1)]);

      const page = await listOf(a, '?page=1&pageSize=10');
      expect(page).toMatchObject({ total: 12, page: 1, pageSize: 10 });
      expect(page.items.map((item) => item.id)).toEqual(
        own
          .slice()
          .reverse()
          .slice(0, 10)
          .map((row) => row.id),
      );
      expect(page.items[0]).toEqual({
        id: own[11]!.id,
        type: 'SYSTEM',
        title: own[11]!.title,
        body: own[11]!.body,
        customerId: null,
        orderId: null,
        customer: null,
        readAt: null,
        createdAt: new Date(NOW.getTime() - MINUTE).toISOString(),
      });
      const second = await listOf(a, '?page=2&pageSize=10');
      expect(second.items.map((item) => item.id)).toEqual([own[1]!.id, own[0]!.id]);
      expect(second.items.map((item) => item.readAt)).toEqual([
        read.toISOString(),
        read.toISOString(),
      ]);

      await as(a).get(`${URL}/unread-count`).expect(200).expect({ unread: 9 });

      const target = own[11]!;
      clock.advance(MINUTE);
      const readAt = clock.now();
      await as(a).post(`${URL}/${target.id}/read`).expect(200).expect({ unread: 8 });
      const afterRead = await prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
      expect(afterRead.readAt).toEqual(readAt);

      // Đọc lại: số không đổi, readAt giữ nguyên.
      clock.advance(MINUTE);
      await as(a).post(`${URL}/${target.id.toUpperCase()}/read`).expect(200).expect({ unread: 8 });
      const again = await prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
      expect(again.readAt).toEqual(readAt);

      await as(a).post(`${URL}/read-all`).expect(200).expect({ unread: 0 });
      await as(a).get(`${URL}/unread-count`).expect(200).expect({ unread: 0 });
      // Đọc tất cả không đổi readAt của thông báo đã đọc trước đó.
      const oldest = await prisma.notification.findUniqueOrThrow({ where: { id: own[0]!.id } });
      expect(oldest.readAt).toEqual(read);

      // Thông báo của B không đổi.
      const bRows = await prisma.notification.findMany({
        where: { id: { in: others.map((row) => row.id) } },
      });
      expect(bRows.map((row) => row.readAt)).toEqual([null, null]);
      await as(b).get(`${URL}/unread-count`).expect(200).expect({ unread: 2 });
    });

    it('uses the default page size and rejects an invalid query with VALIDATION_ERROR', async () => {
      const a = await newUser();
      const page = await listOf(a);
      expect(page).toEqual({ items: [], total: 0, page: 1, pageSize: DEFAULT_PAGE_SIZE });

      for (const query of ['?page=0', '?pageSize=101', '?page=abc']) {
        const res = await as(a).get(`${URL}${query}`).expect(400);
        expect((res.body as { error: { code: string } }).error.code).toBe(
          ErrorCode.VALIDATION_ERROR,
        );
      }
    });

    it('requires a signed-in user who does not have to change the password', async () => {
      await request(app.getHttpServer()).get(`${URL}/unread-count`).expect(401);
      const forced = await createAdminUser(prisma, {
        username: 'nt-forced',
        mustChangePassword: true,
      });
      await as(forced).get(`${URL}/unread-count`).expect(403);
    });
  });

  describe('filters (Story 5.3 TCCN 7)', () => {
    it('filters by type and read state, only among the caller’s notifications', async () => {
      const [a, b] = await Promise.all([newUser(), newUser()]);
      const read = new Date(NOW.getTime() - 30 * MINUTE);
      const expiredUnreadOld = await notify(a.id, 6, { type: NotificationType.EXPIRED });
      const expiredRead = await notify(a.id, 5, { type: NotificationType.EXPIRED, readAt: read });
      const expiredUnreadNew = await notify(a.id, 4, { type: NotificationType.EXPIRED });
      const soonUnread = await notify(a.id, 3, { type: NotificationType.EXPIRING_SOON });
      const soonRead = await notify(a.id, 2, {
        type: NotificationType.EXPIRING_SOON,
        readAt: read,
      });
      const systemUnread = await notify(a.id, 1);
      // Của B: cùng loại, chưa đọc, mới hơn mọi thông báo của A.
      await notify(b.id, 0, { type: NotificationType.EXPIRED });

      const ids = (page: Paginated<NotificationItem>) => page.items.map((item) => item.id);

      const expiredUnread = await listOf(a, '?type=EXPIRED&read=false&page=1&pageSize=20');
      expect(expiredUnread).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(ids(expiredUnread)).toEqual([expiredUnreadNew.id, expiredUnreadOld.id]);
      expect(expiredUnread.items.every((item) => item.type === 'EXPIRED')).toBe(true);
      expect(expiredUnread.items.every((item) => item.readAt === null)).toBe(true);

      const readOnes = await listOf(a, '?read=true');
      expect(readOnes.total).toBe(2);
      expect(ids(readOnes)).toEqual([soonRead.id, expiredRead.id]);

      const unread = await listOf(a, '?read=false');
      expect(ids(unread)).toEqual([
        systemUnread.id,
        soonUnread.id,
        expiredUnreadNew.id,
        expiredUnreadOld.id,
      ]);

      const soon = await listOf(a, '?type=EXPIRING_SOON');
      expect(ids(soon)).toEqual([soonRead.id, soonUnread.id]);

      // Không lọc: như Story 5.2 (6 thông báo của A).
      expect((await listOf(a)).total).toBe(6);
    });

    it.each([
      ['?type=ABC', ['type']],
      ['?read=maybe', ['read']],
      ['?type=ABC&read=maybe', ['type', 'read']],
    ])('rejects %s with 400 VALIDATION_ERROR', async (query, fields) => {
      const a = await newUser();
      const res = await as(a).get(`${URL}${query}`).expect(400);
      const { error } = res.body as {
        error: { code: string; details: { fields: { field: string }[] } };
      };
      expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(error.details.fields.map((item) => item.field)).toEqual(fields);
    });
  });

  describe('someone else’s notification (TCCN 4)', () => {
    it('answers the same 404 to B and ADMIN, for a missing id and a malformed id, and keeps n unread', async () => {
      const [a, b, admin] = await Promise.all([newUser(), newUser(), newUser(AdminRole.ADMIN)]);
      const n = await notify(a.id, 1);

      const bodies = [
        (await as(b).post(`${URL}/${n.id}/read`).expect(404)).body as unknown,
        (await as(b).post(`${URL}/${randomUUID()}/read`).expect(404)).body as unknown,
        (await as(b).post(`${URL}/abc/read`).expect(404)).body as unknown,
        (await as(admin).post(`${URL}/${n.id}/read`).expect(404)).body as unknown,
      ];
      expect(bodies).toEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND, NOT_FOUND]);

      // Đọc tất cả của B và ADMIN cũng không chạm thông báo của A.
      await as(b).post(`${URL}/read-all`).expect(200).expect({ unread: 0 });
      await as(admin).post(`${URL}/read-all`).expect(200).expect({ unread: 0 });
      const row = await prisma.notification.findUniqueOrThrow({ where: { id: n.id } });
      expect(row.readAt).toBeNull();
      expect((await listOf(admin)).total).toBe(0);
    });
  });

  describe('customer out of scope (TCCN 5)', () => {
    it('hides a notification about a customer moved to another staff, keeps one without a customer', async () => {
      const [a, b, admin] = await Promise.all([newUser(), newUser(), newUser(AdminRole.ADMIN)]);
      const k = await createCustomer(prisma, { ownerId: a.id, fullName: 'Khách k' });
      const t1 = await notify(a.id, 2, { customerId: k.id });
      const t2 = await notify(a.id, 1);
      const tAdmin = await notify(admin.id, 1, { customerId: k.id });

      const before = await listOf(a);
      expect(before.items.map((item) => item.id)).toEqual([t2.id, t1.id]);
      expect(before.items[1]?.customer).toEqual({
        id: k.id,
        code: k.code,
        fullName: 'Khách k',
      });

      // Chuyển người phụ trách (Story 2.11 chưa có ở nhánh này: cập nhật ownerId trực tiếp).
      await prisma.customer.update({ where: { id: k.id }, data: { ownerId: b.id } });

      const after = await listOf(a);
      expect(after.items.map((item) => item.id)).toEqual([t2.id]);
      expect(after.total).toBe(1);
      await as(a).get(`${URL}/unread-count`).expect(200).expect({ unread: 1 });
      await as(a).post(`${URL}/${t1.id}/read`).expect(404).expect(NOT_FOUND);
      // B không thấy t1 (thông báo thuộc người nhận); ADMIN vẫn thấy thông báo của mình về k.
      expect((await listOf(b)).items).toEqual([]);
      expect((await listOf(admin)).items.map((item) => item.id)).toEqual([tAdmin.id]);

      // Đọc tất cả không chạm t1 đang bị ẩn.
      await as(a).post(`${URL}/read-all`).expect(200).expect({ unread: 0 });
      const hidden = await prisma.notification.findUniqueOrThrow({ where: { id: t1.id } });
      expect(hidden.readAt).toBeNull();
    });

    it('hides notifications about a soft-deleted customer, for the staff and for ADMIN', async () => {
      const [a, admin] = await Promise.all([newUser(), newUser(AdminRole.ADMIN)]);
      const k = await createCustomer(prisma, { ownerId: a.id });
      const t1 = await notify(a.id, 2, { customerId: k.id });
      const t2 = await notify(a.id, 1);
      const tAdmin = await notify(admin.id, 1, { customerId: k.id });
      await as(a).get(`${URL}/unread-count`).expect(200).expect({ unread: 2 });

      await as(a).delete(`/api/admin/customers/${k.id}`).expect(204);

      expect((await listOf(a)).items.map((item) => item.id)).toEqual([t2.id]);
      await as(a).get(`${URL}/unread-count`).expect(200).expect({ unread: 1 });
      await as(a).post(`${URL}/${t1.id}/read`).expect(404).expect(NOT_FOUND);
      expect((await listOf(admin)).total).toBe(0);
      await as(admin).post(`${URL}/${tAdmin.id}/read`).expect(404).expect(NOT_FOUND);
    });
  });
});
