import type { CustomerList } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CRON_LOCK_NS, CronLockKey } from '../src/common/cron/cron-lock';
import {
  type AdminUser,
  AdminRole,
  type Customer,
  type Notification,
  NotificationType,
  OrderStatus,
} from '../src/generated/prisma/client';
import { TokenCleanupCron } from '../src/modules/admin-auth/token-cleanup.cron';
import { NotificationsCron } from '../src/modules/notifications/notifications.cron';
import { NotificationsGateway } from '../src/modules/notifications/notifications.gateway';
import { SettingsService } from '../src/modules/settings/settings.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { type CreateCustomerInput, createCustomer, createOrder } from './support/sales-data';
import { type ScopeActors, createScopeActors } from './support/scope-actors';

/*
 * Story 5.1: `NotificationsCron` trên DB thật. Cron tắt trong e2e (`CRON_ENABLED=false`), test gọi
 * thẳng `cron.run()`; đồng hồ giả đứng yên ở NOW, chỉ đổi bằng `setNow`. Mỗi test bắt đầu không có
 * khách, đơn, thông báo nào; nhân viên A, B, Admin (scope actors), Admin thứ hai đang hoạt động và một
 * Admin đã bị tắt dùng chung cho cả file.
 */

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const CUSTOMERS_URL = '/api/admin/customers';

/** 23:59:59 giờ VN của ngày `day`/01/2027. */
function endOfJanuary(day: number): Date {
  return new Date(`2027-01-${String(day).padStart(2, '0')}T16:59:59.000Z`);
}

describe('NotificationsCron (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let cron: NotificationsCron;
  let gateway: NotificationsGateway;
  let actors: ScopeActors;
  let admin2: AdminUser;
  let adminOff: AdminUser;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    cron = app.get(NotificationsCron);
    gateway = app.get(NotificationsGateway);
    actors = await createScopeActors(app);
    [admin2, adminOff] = await Promise.all([
      createAdminUser(prisma, { username: 'cron.admin.2', role: AdminRole.ADMIN }),
      createAdminUser(prisma, {
        username: 'cron.admin.off',
        role: AdminRole.ADMIN,
        isActive: false,
      }),
    ]);
  });

  beforeEach(async () => {
    setNow(NOW);
    await prisma.notification.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await setLicenseSettings(prisma, { warnDays: 2 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  function setNow(date: Date): void {
    clock.advance(date.getTime() - clock.now().getTime());
  }

  const staffA = () => actors.staffA;
  const staffB = () => actors.staffB;
  /** Admin đang hoạt động, theo id tăng dần. */
  const activeAdmins = () => [actors.admin.id, admin2.id].sort();
  const customerOf = (owner: Pick<AdminUser, 'id'>, input: Partial<CreateCustomerInput> = {}) =>
    createCustomer(prisma, { ownerId: owner.id, ...input });

  /** Thông báo của một khách (mọi loại), theo người nhận. */
  function notificationsOf(customerId: string): Promise<Notification[]> {
    return prisma.notification.findMany({
      where: { customerId },
      orderBy: [{ recipientId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** `[người nhận, loại, dedupeKey]` của mọi thông báo, đã sắp xếp. */
  async function allKeys(): Promise<[string, string, string][]> {
    const rows = await prisma.notification.findMany({
      select: { recipientId: true, type: true, dedupeKey: true },
    });
    return rows
      .map((row): [string, string, string] => [row.recipientId, row.type, row.dedupeKey])
      .sort((a, b) => a.join('|').localeCompare(b.join('|')));
  }

  /** Bộ ba mong đợi cho mỗi người nhận. */
  function keysFor(
    recipients: string[],
    type: NotificationType,
    dedupeKey: string,
  ): [string, string, string][] {
    return recipients.map((recipientId): [string, string, string] => [
      recipientId,
      type,
      dedupeKey,
    ]);
  }

  function sortKeys(keys: [string, string, string][]): [string, string, string][] {
    return [...keys].sort((a, b) => a.join('|').localeCompare(b.join('|')));
  }

  const soonKey = (c: Pick<Customer, 'id' | 'expiresAt'>) =>
    `EXPIRING_SOON:${c.id}:${c.expiresAt!.toISOString()}`;
  const expiredKey = (c: Pick<Customer, 'id' | 'expiresAt'>) =>
    `EXPIRED:${c.id}:${c.expiresAt!.toISOString()}`;

  /** Giữ khóa advisory của cron ở một kết nối khác (client riêng) cho tới khi gọi `release`. */
  async function holdCronLock(key: CronLockKey): Promise<{ release: () => Promise<void> }> {
    const other = new PrismaService();
    let unblock: () => void = () => undefined;
    const blocker = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const holding = other.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRON_LOCK_NS}::int4, ${key}::int4)`;
        markLocked();
        await blocker;
      },
      { timeout: 30_000 },
    );
    await locked;
    return {
      release: async () => {
        unblock();
        await holding;
        await other.$disconnect();
      },
    };
  }

  describe('lock and switch (TCCN 1)', () => {
    it('returns null at once while another connection holds the cron lock, then runs normally once released', async () => {
      const k = await customerOf(staffA(), { expiresAt: endOfJanuary(10) });
      const emit = jest.spyOn(gateway, 'emitToUser');
      const held = await holdCronLock(CronLockKey.NOTIFICATIONS);
      try {
        await expect(cron.run()).resolves.toBeNull();
        expect(await prisma.notification.count()).toBe(0);
        expect(emit).not.toHaveBeenCalled();
      } finally {
        await held.release();
      }

      await expect(cron.run()).resolves.toEqual({ created: 3 });
      expect(await allKeys()).toEqual(
        sortKeys(
          keysFor([staffA().id, ...activeAdmins()], NotificationType.EXPIRING_SOON, soonKey(k)),
        ),
      );
    });

    it('does not take the lock of the token cleanup job', async () => {
      await customerOf(staffA(), { expiresAt: endOfJanuary(10) });
      const held = await holdCronLock(CronLockKey.TOKEN_CLEANUP);
      try {
        await expect(cron.run()).resolves.toEqual({ created: 3 });
      } finally {
        await held.release();
      }
    });

    it('has no boot run and does nothing on the scheduled ticks with CRON_ENABLED=false (e2e default)', async () => {
      const k = await customerOf(staffA(), { expiresAt: endOfJanuary(10) });
      const settings = jest.spyOn(app.get(SettingsService), 'get');
      const transaction = jest.spyOn(prisma, '$transaction');

      expect(cron.bootRun).toBeUndefined();
      await cron.hourly();
      await app.get(TokenCleanupCron).daily();

      expect(settings).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(await notificationsOf(k.id)).toEqual([]);
    });
  });

  describe('EXPIRING_SOON (TCCN 2, 3, 7, 9)', () => {
    it('notifies k1 only, once per owner and active admin, and nothing on the second run (TCCN 2)', async () => {
      const [k1] = await Promise.all([
        customerOf(staffA(), { expiresAt: endOfJanuary(10), fullName: 'Nguyễn Văn Một' }),
        customerOf(staffA(), { expiresAt: endOfJanuary(11) }),
        customerOf(staffA(), { expiresAt: endOfJanuary(9), locked: true }),
        customerOf(staffA(), {
          expiresAt: endOfJanuary(9),
          deletedAt: new Date('2027-01-07T03:00:00.000Z'),
        }),
      ]);

      await expect(cron.run()).resolves.toEqual({ created: 3 });
      const first = await prisma.notification.findMany({ orderBy: { id: 'asc' } });
      expect(first).toHaveLength(3);
      expect(sortKeys(first.map((row) => [row.recipientId, row.type, row.dedupeKey]))).toEqual(
        sortKeys(
          keysFor([staffA().id, ...activeAdmins()], NotificationType.EXPIRING_SOON, soonKey(k1)),
        ),
      );
      expect(soonKey(k1)).toBe(`EXPIRING_SOON:${k1.id}:2027-01-10T16:59:59.000Z`);
      for (const row of first) {
        expect(row).toMatchObject({
          customerId: k1.id,
          orderId: null,
          title: 'Khách sắp hết hạn',
          body: `Nguyễn Văn Một (${k1.code}) hết hạn lúc 10/01/2027 23:59`,
          readAt: null,
        });
      }
      expect(first.map((row) => row.recipientId)).not.toContain(adminOff.id);

      const emit = jest.spyOn(gateway, 'emitToUser');
      await expect(cron.run()).resolves.toEqual({ created: 0 });
      expect(await prisma.notification.findMany({ orderBy: { id: 'asc' } })).toEqual(first);
      expect(emit).not.toHaveBeenCalled();
    });

    it('notifies again for the new expiry after a renewal, keeping the old notifications (TCCN 3)', async () => {
      const k1 = await customerOf(staffA(), { expiresAt: endOfJanuary(10) });
      await expect(cron.run()).resolves.toEqual({ created: 3 });
      const old = await notificationsOf(k1.id);

      await actors
        .asAdmin()
        .post(`${CUSTOMERS_URL}/${k1.id}/set-expiry`)
        .send({ expiryDate: '2027-01-20', reason: 'Gia hạn thử' })
        .expect(200);
      const renewed = await prisma.customer.findUniqueOrThrow({ where: { id: k1.id } });
      expect(renewed.expiresAt).toEqual(endOfJanuary(20));
      // Còn 12 ngày: chưa sắp hết hạn.
      await expect(cron.run()).resolves.toEqual({ created: 0 });

      // 18/01 12:00 giờ VN: còn 2 ngày.
      setNow(new Date('2027-01-18T05:00:00.000Z'));
      await expect(cron.run()).resolves.toEqual({ created: 3 });
      await expect(cron.run()).resolves.toEqual({ created: 0 });

      const rows = await notificationsOf(k1.id);
      expect(rows).toHaveLength(6);
      expect(rows.filter((row) => old.some((o) => o.id === row.id))).toEqual(old);
      expect(sortKeys(rows.map((row) => [row.recipientId, row.type, row.dedupeKey]))).toEqual(
        sortKeys([
          ...keysFor([staffA().id, ...activeAdmins()], NotificationType.EXPIRING_SOON, soonKey(k1)),
          ...keysFor(
            [staffA().id, ...activeAdmins()],
            NotificationType.EXPIRING_SOON,
            soonKey(renewed),
          ),
        ]),
      );
    });

    it('includes trials and matches GET /customers?status=EXPIRING_SOON of the owner (TCCN 7)', async () => {
      const [k5, k6, k7] = await Promise.all([
        customerOf(staffA(), { isTrial: true, expiresAt: endOfJanuary(9) }),
        customerOf(staffA(), { isTrial: true, expiresAt: endOfJanuary(11) }),
        customerOf(staffA(), { expiresAt: endOfJanuary(10) }),
      ]);

      await expect(cron.run()).resolves.toEqual({ created: 6 });
      expect(await allKeys()).toEqual(
        sortKeys(
          [k5, k7].flatMap((c) =>
            keysFor([staffA().id, ...activeAdmins()], NotificationType.EXPIRING_SOON, soonKey(c)),
          ),
        ),
      );
      expect(await notificationsOf(k6.id)).toEqual([]);

      const res = await actors
        .asStaff(staffA())
        .get(`${CUSTOMERS_URL}?status=EXPIRING_SOON&pageSize=100`)
        .expect(200);
      const listed = (res.body as CustomerList).items.map((item) => item.id).sort();
      const notified = (
        await prisma.notification.findMany({
          where: { recipientId: staffA().id, type: NotificationType.EXPIRING_SOON },
          select: { customerId: true },
        })
      )
        .map((row) => row.customerId)
        .sort();
      expect(listed).toEqual([k5.id, k7.id].sort());
      expect(notified).toEqual(listed);
    });

    it('cuts the days at midnight VN, not UTC (TCCN 9)', async () => {
      // Test chạy với TZ=UTC (`test:e2e`).
      expect(new Date(NOW).getTimezoneOffset()).toBe(0);
      const [k8, k9] = await Promise.all([
        customerOf(staffA(), { expiresAt: endOfJanuary(10) }),
        customerOf(staffA(), { expiresAt: endOfJanuary(11) }),
      ]);

      // 08/01 23:30 giờ VN.
      setNow(new Date('2027-01-08T16:30:00.000Z'));
      await expect(cron.run()).resolves.toEqual({ created: 3 });
      expect(await notificationsOf(k8.id)).toHaveLength(3);
      expect(await notificationsOf(k9.id)).toEqual([]);

      // 09/01 00:30 giờ VN, vẫn là ngày 08/01 theo UTC.
      setNow(new Date('2027-01-08T17:30:00.000Z'));
      await expect(cron.run()).resolves.toEqual({ created: 3 });
      expect(await notificationsOf(k8.id)).toHaveLength(3);
      expect(await allKeys()).toEqual(
        sortKeys(
          [k8, k9].flatMap((c) =>
            keysFor([staffA().id, ...activeAdmins()], NotificationType.EXPIRING_SOON, soonKey(c)),
          ),
        ),
      );
    });
  });

  describe('EXPIRED (TCCN 4)', () => {
    it('notifies only the customer expired one hour ago, once per recipient', async () => {
      const [recent, , lockedOne] = await Promise.all([
        customerOf(staffB(), {
          expiresAt: new Date(NOW.getTime() - HOUR_MS),
          fullName: 'Trần Thị Hai',
        }),
        customerOf(staffB(), { expiresAt: new Date(NOW.getTime() - 8 * DAY_MS) }),
        customerOf(staffB(), { expiresAt: new Date(NOW.getTime() - DAY_MS), locked: true }),
      ]);

      await expect(cron.run()).resolves.toEqual({ created: 3 });
      await expect(cron.run()).resolves.toEqual({ created: 0 });

      expect(await allKeys()).toEqual(
        sortKeys(
          keysFor([staffB().id, ...activeAdmins()], NotificationType.EXPIRED, expiredKey(recent)),
        ),
      );
      for (const row of await notificationsOf(recent.id)) {
        expect(row).toMatchObject({
          orderId: null,
          title: 'Khách đã hết hạn',
          body: `Trần Thị Hai (${recent.code}) hết hạn lúc 08/01/2027 11:00, chưa gia hạn`,
        });
      }
      expect(await notificationsOf(lockedOne.id)).toEqual([]);
    });
  });

  describe('ORDER_PENDING_LONG (TCCN 5)', () => {
    it('notifies the current owner and the active admins, not the creator, after a transfer', async () => {
      const k = await customerOf(staffA(), { fullName: 'Lê Văn Ba' });
      const [d1, d2, d3] = await Promise.all([
        createOrder(prisma, {
          customerId: k.id,
          createdById: staffA().id,
          status: OrderStatus.PENDING,
          createdAt: new Date(NOW.getTime() - 4 * DAY_MS),
        }),
        createOrder(prisma, {
          customerId: k.id,
          createdById: staffA().id,
          status: OrderStatus.PENDING,
          createdAt: new Date(NOW.getTime() - 2 * DAY_MS),
        }),
        createOrder(prisma, {
          customerId: k.id,
          createdById: staffA().id,
          status: OrderStatus.CANCELLED,
          createdAt: new Date(NOW.getTime() - 5 * DAY_MS),
        }),
      ]);
      await actors
        .asAdmin()
        .post(`${CUSTOMERS_URL}/transfer-owner`)
        .send({ customerIds: [k.id], toStaffId: staffB().id })
        .expect(200)
        .expect({ transferred: 1 });

      await expect(cron.run()).resolves.toEqual({ created: 3 });
      await expect(cron.run()).resolves.toEqual({ created: 0 });

      expect(await allKeys()).toEqual(
        sortKeys(
          keysFor(
            [staffB().id, ...activeAdmins()],
            NotificationType.ORDER_PENDING_LONG,
            `ORDER_PENDING_LONG:${d1.id}`,
          ),
        ),
      );
      const rows = await notificationsOf(k.id);
      expect(rows.map((row) => row.recipientId)).not.toContain(staffA().id);
      for (const row of rows) {
        expect(row).toMatchObject({
          orderId: d1.id,
          title: 'Đơn chờ thanh toán quá 3 ngày',
          body: `Đơn ${d1.transferCode} của Lê Văn Ba (${k.code}) chờ từ 04/01/2027 12:00`,
        });
      }
      expect(rows.map((row) => row.orderId)).not.toContain(d2.id);
      expect(rows.map((row) => row.orderId)).not.toContain(d3.id);
    });
  });

  describe('scope (TCCN 6)', () => {
    it('never gives a staff a notification about a customer or an order of another staff', async () => {
      const [aSoon, aExpired, aOrder, bSoon] = await Promise.all([
        customerOf(staffA(), { expiresAt: endOfJanuary(10) }),
        customerOf(staffA(), { expiresAt: new Date(NOW.getTime() - HOUR_MS) }),
        customerOf(staffA()),
        customerOf(staffB(), { expiresAt: endOfJanuary(9) }),
      ]);
      const order = await createOrder(prisma, {
        customerId: aOrder.id,
        createdById: staffA().id,
        status: OrderStatus.PENDING,
        createdAt: new Date(NOW.getTime() - 4 * DAY_MS),
      });

      await expect(cron.run()).resolves.toEqual({ created: 12 });

      const customersOfA = [aSoon.id, aExpired.id, aOrder.id].sort();
      const customersOf = async (recipientId: string) =>
        (
          await prisma.notification.findMany({
            where: { recipientId },
            select: { customerId: true, orderId: true },
          })
        )
          .map((row) => row.customerId!)
          .sort();
      expect(await customersOf(staffA().id)).toEqual(customersOfA);
      expect(await customersOf(staffB().id)).toEqual([bSoon.id]);
      for (const adminId of activeAdmins()) {
        expect(await customersOf(adminId)).toEqual([...customersOfA, bSoon.id].sort());
      }
      expect(
        await prisma.notification.count({ where: { recipientId: staffB().id, orderId: order.id } }),
      ).toBe(0);
      expect(await prisma.notification.count({ where: { recipientId: adminOff.id } })).toBe(0);
    });
  });

  describe('parallel runs', () => {
    it('writes exactly what one run writes when two runs start together, round after round', async () => {
      let expected = 0;
      for (let round = 1; round <= 5; round += 1) {
        const soon = await customerOf(staffA(), { expiresAt: endOfJanuary(9) });
        const waiting = await customerOf(staffB());
        await createOrder(prisma, {
          customerId: waiting.id,
          createdById: staffB().id,
          status: OrderStatus.PENDING,
          createdAt: new Date(NOW.getTime() - 4 * DAY_MS),
        });
        expected += 6;

        const results = await Promise.all([cron.run(), cron.run()]);
        const created = results.reduce((sum, result) => sum + (result?.created ?? 0), 0);
        expect({ round, created }).toEqual({ round, created: 6 });
        expect(results.some((result) => result !== null && result.created === 6)).toBe(true);
        expect({ round, total: await prisma.notification.count() }).toEqual({
          round,
          total: expected,
        });
        expect(await notificationsOf(soon.id)).toHaveLength(3);
      }
    });
  });
});
