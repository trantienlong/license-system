import {
  NotificationEvent,
  type NotificationItem,
  type NotificationUnreadCount,
  type OrderItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import {
  type AdminUser,
  DurationUnit,
  NotificationType,
  OrderStatus,
  type Plan,
} from '../src/generated/prisma/client';
import { NotificationsCron } from '../src/modules/notifications/notifications.cron';
import { PrismaService } from '../src/prisma/prisma.service';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createOrder, createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';
import {
  type ReceivedEvent,
  type TestSocket,
  baseUrlOf,
  closeAll,
  connectSocket,
  settle,
  waitForEvents,
} from './support/socket-client';

/*
 * Story 5.1 TCCN 6, 8: thông báo vừa tạo được đẩy realtime qua gateway `/ws` của Story 5.2 sau khi
 * transaction commit: các lượt cron (gọi thẳng `cron.run()`, cron tắt trong e2e) và lần nhân viên xác
 * nhận đơn (`ORDER_COMPLETED_BY_STAFF`, Story 2.9). App lắng nghe cổng thật (`listen(0)`) cho client
 * Socket.IO; đồng hồ giả đứng yên ở NOW.
 */

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** 10/01/2027 23:59:59 giờ VN: còn 2 ngày. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 20/01/2027 23:59:59 giờ VN: còn 12 ngày (gia hạn, không sắp hết hạn). */
const JAN_20_END = new Date('2027-01-20T16:59:59.000Z');
const ORDERS_URL = '/api/admin/orders';
const CUSTOMERS_URL = '/api/admin/customers';
const confirmUrl = (id: string) => `${ORDERS_URL}/${id}/confirm`;
const PAYMENT = { amountReceived: 500_000, paymentMethod: 'BANK_TRANSFER' } as const;

/** Payload của `notification:new`. */
function notificationOf(event: ReceivedEvent): NotificationItem {
  expect(event.event).toBe(NotificationEvent.NEW);
  return (event.payload as { notification: NotificationItem }).notification;
}

describe('Notifications realtime push (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: AccessTokenService;
  let cron: NotificationsCron;
  let actors: ScopeActors;
  let baseUrl: string;
  /** Gói 1 tháng 500.000 ₫. */
  let plan: Plan;
  /** Socket mở trong một test, đóng sau test. */
  const open: TestSocket[] = [];

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    baseUrl = baseUrlOf(app);
    prisma = app.get(PrismaService);
    tokens = app.get(AccessTokenService);
    cron = app.get(NotificationsCron);
    actors = await createScopeActors(app);
    plan = await createPlan(prisma, {
      name: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 500_000,
    });
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await setLicenseSettings(prisma, { warnDays: 2 });
  });

  afterEach(() => {
    closeAll(open.splice(0));
  });

  afterAll(async () => {
    await app.close();
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);

  async function connectAs(user: Pick<AdminUser, 'id'>): Promise<TestSocket> {
    const socket = await connectSocket(baseUrl, tokens.sign(user.id));
    open.push(socket);
    return socket;
  }

  /** id các thông báo của `recipientId` trong DB, đã sắp xếp. */
  async function idsOf(recipientId: string): Promise<string[]> {
    const rows = await prisma.notification.findMany({
      where: { recipientId },
      select: { id: true },
    });
    return rows.map((row) => row.id).sort();
  }

  /**
   * Socket nhận đúng `count` sự kiện `notification:new` cho các dòng của người nhận rồi một
   * `notification:count` cuối với số chưa đọc `unread`.
   */
  async function expectPushed(
    socket: TestSocket,
    recipientId: string,
    count: number,
    unread: number,
  ): Promise<NotificationItem[]> {
    const events = await waitForEvents(socket, count + 1);
    expect(events.map((event) => event.event)).toEqual([
      ...Array<string>(count).fill(NotificationEvent.NEW),
      NotificationEvent.COUNT,
    ]);
    const items = events.slice(0, count).map(notificationOf);
    expect(items.map((item) => item.id).sort()).toEqual(await idsOf(recipientId));
    expect(events[count]!.payload as NotificationUnreadCount).toEqual({ unread });
    return items;
  }

  it('pushes every row a cron run creates to its recipient only, then the count, and nothing on a run that creates nothing (TCCN 6, 8)', async () => {
    const { staffA, staffB, admin } = actors;
    const [aSoon, aExpired, aWaiting, bSoon] = await Promise.all([
      createCustomer(prisma, { ownerId: staffA.id, expiresAt: JAN_10_END }),
      createCustomer(prisma, { ownerId: staffA.id, expiresAt: new Date(NOW.getTime() - HOUR_MS) }),
      createCustomer(prisma, { ownerId: staffA.id }),
      createCustomer(prisma, { ownerId: staffB.id, expiresAt: JAN_10_END }),
    ]);
    await createOrder(prisma, {
      customerId: aWaiting.id,
      createdById: staffA.id,
      status: OrderStatus.PENDING,
      createdAt: new Date(NOW.getTime() - 4 * DAY_MS),
    });
    const [adminSocket, aSocket, bSocket] = await Promise.all([
      connectAs(admin),
      connectAs(staffA),
      connectAs(staffB),
    ]);

    // Người nhận: người phụ trách + Admin duy nhất của file.
    await expect(cron.run()).resolves.toEqual({ created: 8 });

    const forAdmin = await expectPushed(adminSocket, admin.id, 4, 4);
    expect(forAdmin.map((item) => item.type).sort()).toEqual(
      [
        NotificationType.EXPIRED,
        NotificationType.EXPIRING_SOON,
        NotificationType.EXPIRING_SOON,
        NotificationType.ORDER_PENDING_LONG,
      ].sort(),
    );
    const forA = await expectPushed(aSocket, staffA.id, 3, 3);
    expect(forA.map((item) => item.customerId).sort()).toEqual(
      [aSoon.id, aExpired.id, aWaiting.id].sort(),
    );
    const forB = await expectPushed(bSocket, staffB.id, 1, 1);
    expect(forB.map((item) => item.customerId)).toEqual([bSoon.id]);

    // Chạy lại: không có dòng mới, không phát gì.
    await expect(cron.run()).resolves.toEqual({ created: 0 });
    await settle();
    expect([adminSocket, aSocket, bSocket].map((socket) => socket.events.length)).toEqual([
      5, 4, 2,
    ]);
    // Socket của B không bao giờ nhận gì về khách của A.
    const aCustomers = new Set([aSoon.id, aExpired.id, aWaiting.id]);
    for (const event of bSocket.events) {
      if (event.event === NotificationEvent.NEW) {
        expect(aCustomers.has(notificationOf(event).customerId!)).toBe(false);
      }
    }
  });

  it('pushes ORDER_COMPLETED_BY_STAFF to the admin after each staff confirmation commits, never on a failed or an admin confirmation (TCCN 8)', async () => {
    const { staffA, admin } = actors;
    const [k1, k2, k3] = await Promise.all(
      [1, 2, 3].map(() =>
        createCustomer(prisma, {
          ownerId: staffA.id,
          expiresAt: JAN_20_END,
          firstActivatedAt: new Date('2026-12-01T03:00:00.000Z'),
        }),
      ),
    );
    const [adminSocket, aSocket] = await Promise.all([connectAs(admin), connectAs(staffA)]);
    const pending = async (customerId: string): Promise<OrderItem> => {
      const res = await asA().post(ORDERS_URL).send({ customerId, planId: plan.id }).expect(201);
      return res.body as OrderItem;
    };

    // 1. Xác nhận đã thu một đơn chờ (Story 2.9).
    const d1 = await pending(k1!.id);
    await asA().post(confirmUrl(d1.id)).send(PAYMENT).expect(200);
    let events = await waitForEvents(adminSocket, 2);
    const first = notificationOf(events[0]!);
    expect(first).toMatchObject({
      type: NotificationType.ORDER_COMPLETED_BY_STAFF,
      orderId: d1.id,
      customerId: k1!.id,
      title: 'Nhân viên xác nhận đã thu',
      readAt: null,
    });
    // Sự kiện mang dòng đã commit.
    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: first.id } });
    expect(stored).toMatchObject({ recipientId: admin.id, orderId: d1.id });
    expect(events[1]).toEqual({ event: NotificationEvent.COUNT, payload: { unread: 1 } });

    // 2. Gia hạn nhanh: tạo và xác nhận trong một request.
    const quick = await asA()
      .post(`${ORDERS_URL}?confirm=true`)
      .send({ customerId: k2!.id, planId: plan.id, payment: PAYMENT })
      .expect(201);
    events = await waitForEvents(adminSocket, 4);
    expect(notificationOf(events[2]!)).toMatchObject({
      type: NotificationType.ORDER_COMPLETED_BY_STAFF,
      orderId: (quick.body as OrderItem).id,
    });
    expect(events[3]).toEqual({ event: NotificationEvent.COUNT, payload: { unread: 2 } });

    // 3. Tạo khách "Kích hoạt ngay".
    const created = await asA()
      .post(CUSTOMERS_URL)
      .send({
        fullName: 'Khách kích hoạt ngay',
        username: 'kich.hoat.ngay',
        password: 'Mat-khau-1',
        activation: 'ACTIVATE_NOW',
        order: { planId: plan.id },
        payment: PAYMENT,
      })
      .expect(201);
    events = await waitForEvents(adminSocket, 6);
    expect(notificationOf(events[4]!)).toMatchObject({
      type: NotificationType.ORDER_COMPLETED_BY_STAFF,
      orderId: (created.body as { order: OrderItem }).order.id,
    });
    expect(events[5]).toEqual({ event: NotificationEvent.COUNT, payload: { unread: 3 } });

    // 4. Xác nhận lỗi (đơn không còn chờ, transaction không commit): không phát gì.
    await asA().post(confirmUrl(d1.id)).send(PAYMENT).expect(409);
    // 5. Admin xác nhận: không có thông báo, không phát gì.
    const d4 = await pending(k3!.id);
    await asAdmin().post(confirmUrl(d4.id)).send(PAYMENT).expect(200);

    await settle();
    expect(adminSocket.events).toHaveLength(6);
    expect(aSocket.events).toEqual([]);
    expect(await prisma.notification.count({ where: { orderId: d4.id } })).toBe(0);
    expect(await prisma.notification.count()).toBe(3);
  });
});
