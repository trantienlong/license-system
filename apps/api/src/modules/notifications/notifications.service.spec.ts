import { Logger } from '@nestjs/common';
import { type AdminMe, ErrorCode, NotificationEvent } from '@license-system/shared';
import type { AdminUserCache, CachedAdminUser } from '../../common/auth/admin-user.cache';
import { exportStub } from '../../../test/support/export-stub';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import type { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

const STAFF_ID = '6f1c0000-0000-4000-8000-000000000002';
const ADMIN_ID = '6f1c0000-0000-4000-8000-000000000001';
const NOTIFICATION_ID = '7a2d0000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '8b3e0000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-15T05:00:00Z');

const STAFF: AdminMe = {
  id: STAFF_ID,
  username: 'an',
  fullName: 'Nguyễn Văn An',
  role: 'STAFF',
  mustChangePassword: false,
};
const ADMIN: AdminMe = { ...STAFF, id: ADMIN_ID, username: 'admin', role: 'ADMIN' };

/** Điều kiện thấy được mong đợi của STAFF: của mình, không gắn khách hoặc khách mình phụ trách. */
function staffVisible(extra: object = {}) {
  return {
    AND: [
      { recipientId: STAFF_ID },
      {
        OR: [
          { customerId: null },
          { customer: { AND: [{ deletedAt: null, ownerId: STAFF_ID }, {}] } },
        ],
      },
      extra,
    ],
  };
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICATION_ID,
    type: 'EXPIRING_SOON',
    title: 'Sắp hết hạn',
    body: 'Khách KH000001 còn 2 ngày.',
    customerId: CUSTOMER_ID,
    orderId: null,
    readAt: null,
    createdAt: new Date('2026-12-15T04:55:00Z'),
    customer: { id: CUSTOMER_ID, code: 'KH000001', fullName: 'Khách Một' },
    ...overrides,
  };
}

function cachedUser(overrides: Partial<CachedAdminUser> = {}): CachedAdminUser {
  return {
    id: STAFF_ID,
    username: 'an',
    fullName: 'Nguyễn Văn An',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    deletedAt: null,
    ...overrides,
  };
}

function setup({ users = new Map<string, CachedAdminUser>(), warnDays = 2 } = {}) {
  const notification = {
    count: jest.fn(() => Promise.resolve(4)),
    findMany: jest.fn(() => Promise.resolve([row()] as unknown[])),
    findFirst: jest.fn(() => Promise.resolve({ id: NOTIFICATION_ID } as unknown)),
    updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
    createManyAndReturn: jest.fn(() => Promise.resolve([] as unknown[])),
  };
  const customer = { count: jest.fn(() => Promise.resolve(0)) };
  const prisma = {
    notification,
    customer,
    $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
  };
  const cache = { get: jest.fn((id: string) => Promise.resolve(users.get(id) ?? null)) };
  const gateway = { emitToUser: jest.fn() };
  const exported = exportStub();
  const settings = {
    get: jest.fn(() => Promise.resolve({ ...SETTING_DEFAULTS.license, warnDays })),
  };
  const service = new NotificationsService(
    prisma as unknown as PrismaService,
    new CustomerScopeService(prisma as unknown as PrismaService),
    cache as unknown as AdminUserCache,
    gateway as unknown as NotificationsGateway,
    settings as unknown as SettingsService,
    { now: () => NOW },
    exported.exports,
  );
  return { service, prisma, notification, customer, cache, gateway, settings, exported };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppException);
  return err as AppException;
}

describe('NotificationsService visibility', () => {
  it('lists only the caller’s notifications without a customer or with a customer in scope', async () => {
    const { service, notification } = setup();
    await service.list(STAFF, { page: 2, pageSize: 10 });
    expect(notification.count).toHaveBeenCalledWith({ where: staffVisible() });
    expect(notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: staffVisible(),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 10,
        take: 10,
      }),
    );
  });

  it('keeps ADMIN to its own notifications and drops only soft-deleted customers', async () => {
    const { service, notification } = setup();
    await service.unreadCount(ADMIN);
    expect(notification.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { recipientId: ADMIN_ID },
          { OR: [{ customerId: null }, { customer: { AND: [{ deletedAt: null }, {}] } }] },
          { readAt: null },
        ],
      },
    });
  });

  it('returns the page with ISO dates and the customer of each notification', async () => {
    const { service, notification } = setup();
    notification.count.mockResolvedValueOnce(12);
    notification.findMany.mockResolvedValueOnce([
      row({ readAt: new Date('2026-12-15T04:58:00Z') }),
      row({ id: 'other', customerId: null, customer: null, type: 'SYSTEM' }),
    ]);
    await expect(service.list(STAFF, { page: 1, pageSize: 10 })).resolves.toEqual({
      items: [
        {
          id: NOTIFICATION_ID,
          type: 'EXPIRING_SOON',
          title: 'Sắp hết hạn',
          body: 'Khách KH000001 còn 2 ngày.',
          customerId: CUSTOMER_ID,
          orderId: null,
          customer: { id: CUSTOMER_ID, code: 'KH000001', fullName: 'Khách Một' },
          readAt: '2026-12-15T04:58:00.000Z',
          createdAt: '2026-12-15T04:55:00.000Z',
        },
        expect.objectContaining({ id: 'other', customer: null, readAt: null, type: 'SYSTEM' }),
      ],
      total: 12,
      page: 1,
      pageSize: 10,
    });
  });
});

describe('NotificationsService.export (Story 6.1)', () => {
  const RES = { fake: 'response' };

  it('snapshots the visible notifications newest first, then writes the thong-bao file', async () => {
    const { service, notification, exported } = setup();
    const other = row({
      id: 'n2',
      type: 'SYSTEM',
      title: 'Hệ thống',
      body: 'Bảo trì',
      customerId: null,
      customer: null,
      readAt: new Date('2026-12-15T05:00:00Z'),
    });
    notification.findMany
      .mockResolvedValueOnce([{ id: NOTIFICATION_ID }, { id: 'n2' }])
      .mockResolvedValueOnce([other, row()]);

    await service.export(STAFF, RES as never);

    const calls = notification.findMany.mock.calls as unknown as [Record<string, unknown>][];
    expect(calls[0]![0]).toEqual({
      where: staffVisible(),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
      take: 50_001,
    });
    expect(calls[1]![0]).toMatchObject({
      where: staffVisible({ id: { in: [NOTIFICATION_ID, 'n2'] } }),
    });
    expect(exported.captured).toEqual([
      {
        res: RES,
        fileName: 'thong-bao',
        sheetName: 'Thông báo',
        headers: ['Thời gian', 'Loại', 'Tiêu đề', 'Nội dung', 'Mã khách', 'Khách', 'Đã đọc lúc'],
        rows: [
          [
            new Date('2026-12-15T04:55:00Z'),
            'Sắp hết hạn',
            'Sắp hết hạn',
            'Khách KH000001 còn 2 ngày.',
            'KH000001',
            'Khách Một',
            null,
          ],
          [
            new Date('2026-12-15T04:55:00Z'),
            'Hệ thống',
            'Hệ thống',
            'Bảo trì',
            null,
            null,
            new Date('2026-12-15T05:00:00Z'),
          ],
        ],
      },
    ]);
    expect(notification.updateMany).not.toHaveBeenCalled();
  });

  it('applies the type and read filters of Story 5.3 to the snapshot', async () => {
    const { service, notification } = setup();
    notification.findMany.mockResolvedValueOnce([]);

    await service.export(STAFF, RES as never, { type: 'EXPIRED', read: false });

    const calls = notification.findMany.mock.calls as unknown as [Record<string, unknown>][];
    expect(calls[0]![0]).toMatchObject({ where: staffVisible({ type: 'EXPIRED', readAt: null }) });
  });

  it('answers 413 before streaming when over 50.000 notifications are visible', async () => {
    const { service, notification, exported } = setup();
    notification.findMany.mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: String(i) })),
    );

    const err = await errorOf(service.export(STAFF, RES as never));

    expect(err.code).toBe(ErrorCode.EXPORT_TOO_LARGE);
    expect(exported.stub.stream).not.toHaveBeenCalled();
  });
});

describe('NotificationsService.list filters (Story 5.3 TCCN 7)', () => {
  it('adds the type and unread filters to the visible condition', async () => {
    const { service, notification } = setup();
    await service.list(STAFF, { page: 1, pageSize: 20, type: 'EXPIRED', read: false });
    const where = staffVisible({ type: 'EXPIRED', readAt: null });
    expect(notification.count).toHaveBeenCalledWith({ where });
    expect(notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where, skip: 0, take: 20 }),
    );
  });

  it('filters the read notifications with readAt not null', async () => {
    const { service, notification } = setup();
    await service.list(STAFF, { page: 1, pageSize: 20, read: true });
    expect(notification.count).toHaveBeenCalledWith({
      where: staffVisible({ readAt: { not: null } }),
    });
  });

  it('filters by type only, for ADMIN too, keeping the visible condition', async () => {
    const { service, notification } = setup();
    await service.list(ADMIN, { page: 1, pageSize: 20, type: 'SYSTEM' });
    expect(notification.count).toHaveBeenCalledWith({
      where: {
        AND: [
          { recipientId: ADMIN_ID },
          { OR: [{ customerId: null }, { customer: { AND: [{ deletedAt: null }, {}] } }] },
          { type: 'SYSTEM' },
        ],
      },
    });
  });

  it('keeps the Story 5.2 condition without filters', async () => {
    const { service, notification } = setup();
    await service.list(STAFF, { page: 1, pageSize: 20 });
    expect(notification.count).toHaveBeenCalledWith({ where: staffVisible() });
  });
});

describe('NotificationsService.loginSummary (Story 5.3 TCCN 1)', () => {
  /** 00:00 giờ VN của ngày sau `NOW` (15/12/2026 12:00 VN) + `warnDays`: 18/12/2026 với 2 ngày. */
  const WARN_END_2 = new Date('2026-12-17T17:00:00.000Z');
  const WARN_END_5 = new Date('2026-12-20T17:00:00.000Z');
  /** `NOW` − 7 × 24 giờ. */
  const RECENT_START = new Date('2026-12-08T05:00:00.000Z');

  function expiringSoon(warnEnd: Date) {
    return { locked: false, expiresAt: { gt: NOW, lt: warnEnd } };
  }
  const recentlyExpired = { locked: false, expiresAt: { gt: RECENT_START, lte: NOW } };

  it('counts the staff’s own customers expiring soon and recently expired in one transaction', async () => {
    const { service, prisma, customer, settings } = setup();
    customer.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);

    await expect(service.loginSummary(STAFF)).resolves.toEqual({ expiringSoon: 2, expired: 1 });

    expect(settings.get).toHaveBeenCalledWith('license');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(customer.count.mock.calls).toEqual([
      [{ where: { AND: [{ deletedAt: null, ownerId: STAFF_ID }, expiringSoon(WARN_END_2)] } }],
      [{ where: { AND: [{ deletedAt: null, ownerId: STAFF_ID }, recentlyExpired] } }],
    ]);
  });

  it('counts every customer not deleted for ADMIN, with warnDays from the settings', async () => {
    const { service, customer } = setup({ warnDays: 5 });
    customer.count.mockResolvedValueOnce(3).mockResolvedValueOnce(0);

    await expect(service.loginSummary(ADMIN)).resolves.toEqual({ expiringSoon: 3, expired: 0 });

    expect(customer.count.mock.calls).toEqual([
      [{ where: { AND: [{ deletedAt: null }, expiringSoon(WARN_END_5)] } }],
      [{ where: { AND: [{ deletedAt: null }, recentlyExpired] } }],
    ]);
  });
});

describe('NotificationsService.markRead', () => {
  it.each(['abc', '123', `${NOTIFICATION_ID}x`])(
    'answers 404 for id %s without touching the DB',
    async (id) => {
      const { service, notification, gateway } = setup();
      expect((await errorOf(service.markRead(STAFF, id))).code).toBe(ErrorCode.NOT_FOUND);
      expect(notification.updateMany).not.toHaveBeenCalled();
      expect(notification.findFirst).not.toHaveBeenCalled();
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    },
  );

  it('marks an unread visible notification at the clock time and emits the new count', async () => {
    const { service, notification, gateway } = setup();
    notification.count.mockResolvedValueOnce(8);
    await expect(service.markRead(STAFF, NOTIFICATION_ID.toUpperCase())).resolves.toEqual({
      unread: 8,
    });
    expect(notification.updateMany).toHaveBeenCalledWith({
      where: staffVisible({ id: NOTIFICATION_ID, readAt: null }),
      data: { readAt: NOW },
    });
    expect(notification.findFirst).not.toHaveBeenCalled();
    expect(gateway.emitToUser).toHaveBeenCalledWith(STAFF_ID, NotificationEvent.COUNT, {
      unread: 8,
    });
  });

  it('keeps readAt and emits nothing when the notification is already read', async () => {
    const { service, notification, gateway } = setup();
    notification.updateMany.mockResolvedValueOnce({ count: 0 });
    notification.count.mockResolvedValueOnce(8);
    await expect(service.markRead(STAFF, NOTIFICATION_ID)).resolves.toEqual({ unread: 8 });
    expect(notification.findFirst).toHaveBeenCalledWith({
      where: staffVisible({ id: NOTIFICATION_ID }),
      select: { id: true },
    });
    expect(notification.updateMany).toHaveBeenCalledTimes(1);
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('answers 404 when the notification is not visible to the caller', async () => {
    const { service, notification, gateway } = setup();
    notification.updateMany.mockResolvedValueOnce({ count: 0 });
    notification.findFirst.mockResolvedValueOnce(null);
    const err = await errorOf(service.markRead(STAFF, NOTIFICATION_ID));
    expect(err.code).toBe(ErrorCode.NOT_FOUND);
    expect(err.getStatus()).toBe(404);
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });
});

describe('NotificationsService.markAllRead', () => {
  it('marks every visible unread notification and emits the new count', async () => {
    const { service, notification, gateway } = setup();
    notification.updateMany.mockResolvedValueOnce({ count: 3 });
    notification.count.mockResolvedValueOnce(0);
    await expect(service.markAllRead(STAFF)).resolves.toEqual({ unread: 0 });
    expect(notification.updateMany).toHaveBeenCalledWith({
      where: staffVisible({ readAt: null }),
      data: { readAt: NOW },
    });
    expect(gateway.emitToUser).toHaveBeenCalledWith(STAFF_ID, NotificationEvent.COUNT, {
      unread: 0,
    });
  });

  it('emits nothing when nothing changes', async () => {
    const { service, notification, gateway } = setup();
    notification.updateMany.mockResolvedValueOnce({ count: 0 });
    notification.count.mockResolvedValueOnce(0);
    await expect(service.markAllRead(STAFF)).resolves.toEqual({ unread: 0 });
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });
});

describe('NotificationsService.create', () => {
  it('returns nothing without writing when there is no data', async () => {
    const { service, notification } = setup();
    await expect(service.create(notification as never, [])).resolves.toEqual([]);
    expect(notification.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('inserts through the given client, skipping duplicates, and returns the inserted rows', async () => {
    const { service } = setup();
    const inserted = [{ id: NOTIFICATION_ID, recipientId: STAFF_ID }];
    const tx = { notification: { createManyAndReturn: jest.fn(() => Promise.resolve(inserted)) } };
    const data = [
      {
        recipientId: STAFF_ID,
        type: 'SYSTEM' as const,
        title: 'Hệ thống',
        body: 'Nội dung',
        dedupeKey: 'SYSTEM:1',
      },
    ];
    await expect(service.create(tx as never, data)).resolves.toBe(inserted);
    expect(tx.notification.createManyAndReturn).toHaveBeenCalledWith({
      data,
      skipDuplicates: true,
      select: { id: true, recipientId: true },
    });
  });
});

describe('NotificationsService.publish', () => {
  const OTHER_ID = '7a2d0000-0000-4000-8000-000000000002';

  it('reads and emits nothing for an empty list (nothing new was inserted)', async () => {
    const { service, notification, cache, gateway } = setup();
    await service.publish([]);
    expect(cache.get).not.toHaveBeenCalled();
    expect(notification.findMany).not.toHaveBeenCalled();
    expect(notification.count).not.toHaveBeenCalled();
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('emits each new notification oldest first, then one count, per active recipient', async () => {
    const { service, notification, gateway } = setup({
      users: new Map([[STAFF_ID, cachedUser()]]),
    });
    notification.findMany.mockResolvedValueOnce([row(), row({ id: OTHER_ID })]);
    notification.count.mockResolvedValueOnce(5);

    await service.publish([
      { id: NOTIFICATION_ID, recipientId: STAFF_ID },
      { id: OTHER_ID, recipientId: STAFF_ID },
    ]);

    expect(notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: staffVisible({ id: { in: [NOTIFICATION_ID, OTHER_ID] } }),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(gateway.emitToUser.mock.calls).toEqual([
      [
        STAFF_ID,
        NotificationEvent.NEW,
        { notification: expect.objectContaining({ id: NOTIFICATION_ID }) },
      ],
      [
        STAFF_ID,
        NotificationEvent.NEW,
        { notification: expect.objectContaining({ id: OTHER_ID }) },
      ],
      [STAFF_ID, NotificationEvent.COUNT, { unread: 5 }],
    ]);
  });

  it.each([
    ['missing', null],
    ['disabled', cachedUser({ isActive: false })],
    ['soft-deleted', cachedUser({ deletedAt: NOW })],
  ])('skips a %s recipient', async (_name, user) => {
    const users = new Map<string, CachedAdminUser>();
    if (user) users.set(STAFF_ID, user);
    const { service, notification, gateway } = setup({ users });
    await service.publish([{ id: NOTIFICATION_ID, recipientId: STAFF_ID }]);
    expect(notification.findMany).not.toHaveBeenCalled();
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('emits nothing when none of the notifications is visible to the recipient', async () => {
    const { service, notification, gateway } = setup({
      users: new Map([[STAFF_ID, cachedUser()]]),
    });
    notification.findMany.mockResolvedValueOnce([]);
    await service.publish([{ id: NOTIFICATION_ID, recipientId: STAFF_ID }]);
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });

  it('logs a failure for one recipient and still publishes to the others', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const { service, notification, gateway } = setup({
        users: new Map([
          [STAFF_ID, cachedUser()],
          [ADMIN_ID, cachedUser({ id: ADMIN_ID, role: 'ADMIN' })],
        ]),
      });
      notification.findMany
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce([row({ id: OTHER_ID })]);
      notification.count.mockResolvedValueOnce(1);

      await service.publish([
        { id: NOTIFICATION_ID, recipientId: STAFF_ID },
        { id: OTHER_ID, recipientId: ADMIN_ID },
      ]);

      expect(log).toHaveBeenCalledTimes(1);
      expect(gateway.emitToUser.mock.calls.map((call) => (call as unknown[]).slice(0, 2))).toEqual([
        [ADMIN_ID, NotificationEvent.NEW],
        [ADMIN_ID, NotificationEvent.COUNT],
      ]);
    } finally {
      log.mockRestore();
    }
  });
});
