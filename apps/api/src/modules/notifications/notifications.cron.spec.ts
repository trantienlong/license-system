import { Logger } from '@nestjs/common';
import { CRON_LOCK_NS, CronLockKey } from '../../common/cron/cron-lock';
import type { Env } from '../../config/env';
import type { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import {
  EXPIRED_TITLE,
  EXPIRING_SOON_TITLE,
  NOTIFICATIONS_CRON,
  NOTIFICATIONS_CRON_JOB,
  NotificationsCron,
  ORDER_PENDING_LONG_TITLE,
} from './notifications.cron';
import type { CreatedNotification, NotificationsService } from './notifications.service';

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN (còn 2 ngày). */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');
/** 08/01/2027 11:00 giờ VN (hết hạn 1 giờ trước). */
const HOUR_AGO = new Date('2027-01-08T04:00:00.000Z');
/** 04/01/2027 09:15 giờ VN (đơn chờ 4 ngày). */
const FOUR_DAYS_AGO = new Date('2027-01-04T02:15:00.000Z');

const ADMIN_1 = '6f1c0000-0000-4000-8000-0000000000a1';
const ADMIN_2 = '6f1c0000-0000-4000-8000-0000000000a2';
const STAFF_A = '6f1c0000-0000-4000-8000-00000000000a';
const STAFF_B = '6f1c0000-0000-4000-8000-00000000000b';
/** Nhân viên đã bị tắt nhưng vẫn là người phụ trách. */
const STAFF_OFF = '6f1c0000-0000-4000-8000-0000000000ff';

interface CustomerRow {
  id: string;
  code: string;
  fullName: string;
  ownerId: string;
  expiresAt: Date;
}

interface OrderRow {
  id: string;
  transferCode: string;
  createdAt: Date;
  customer: Omit<CustomerRow, 'expiresAt'>;
}

function customer(n: number, ownerId: string, expiresAt: Date): CustomerRow {
  return {
    id: `7a2d0000-0000-4000-8000-00000000000${n}`,
    code: `KH00000${n}`,
    fullName: `Khách ${n}`,
    ownerId,
    expiresAt,
  };
}

type Where = Record<string, unknown>;

interface SetupOptions {
  locked?: boolean;
  admins?: string[];
  expiring?: CustomerRow[];
  expired?: CustomerRow[];
  pending?: OrderRow[];
  warnDays?: number;
  cronEnabled?: boolean;
}

function setup({
  locked = true,
  admins = [ADMIN_1, ADMIN_2],
  expiring = [],
  expired = [],
  pending = [],
  warnDays = 2,
  cronEnabled = true,
}: SetupOptions = {}) {
  /** Thứ tự các bước, để kiểm khóa trước mọi truy vấn và đẩy sau commit. */
  const steps: string[] = [];
  const tx = {
    $queryRaw: jest.fn<Promise<{ locked: boolean }[]>, [TemplateStringsArray, ...unknown[]]>(() => {
      steps.push('lock');
      return Promise.resolve([{ locked }]);
    }),
    adminUser: {
      findMany: jest.fn(() => {
        steps.push('admins');
        return Promise.resolve(admins.map((id) => ({ id })));
      }),
    },
    customer: {
      // Lượt "đã hết hạn" lọc `expiresAt.lte`; lượt "sắp hết hạn" thì không.
      findMany: jest.fn((args: { where: { AND: Where[] } }) => {
        const condition = args.where.AND[1] as { expiresAt: Where };
        const isExpired = 'lte' in condition.expiresAt;
        steps.push(isExpired ? 'expired' : 'expiring');
        return Promise.resolve(isExpired ? expired : expiring);
      }),
    },
    order: {
      findMany: jest.fn(() => {
        steps.push('pending');
        return Promise.resolve(pending);
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn<
      Promise<unknown>,
      [(client: typeof tx) => Promise<unknown>, { timeout: number }?]
    >(async (fn) => {
      const result = await fn(tx);
      steps.push('commit');
      return result;
    }),
  };
  const notifications = {
    create: jest.fn(
      (_client: unknown, data: { recipientId: string }[]): Promise<CreatedNotification[]> => {
        steps.push('create');
        return Promise.resolve(
          data.map((row, index) => ({
            id: `notification-${index + 1}`,
            recipientId: row.recipientId,
          })),
        );
      },
    ),
    publish: jest.fn<Promise<void>, [readonly CreatedNotification[]]>(() => {
      steps.push('publish');
      return Promise.resolve();
    }),
  };
  const settings = {
    get: jest.fn(() => Promise.resolve({ ...SETTING_DEFAULTS.license, warnDays })),
  };
  const cron = new NotificationsCron(
    prisma as unknown as PrismaService,
    settings as unknown as SettingsService,
    notifications as unknown as NotificationsService,
    { now: () => NOW },
    { CRON_ENABLED: cronEnabled } as Env,
  );
  return { cron, prisma, tx, notifications, settings, steps };
}

type Setup = ReturnType<typeof setup>;

/** Dữ liệu `cron.run()` đưa cho `NotificationsService.create`. */
function createdData(ctx: Setup): Record<string, unknown>[] {
  const [client, data] = ctx.notifications.create.mock.calls[0]!;
  expect(client).toBe(ctx.tx);
  return data as unknown as Record<string, unknown>[];
}

describe('NotificationsCron.run', () => {
  it('locks first, then reads with the conditions of architecture 9 inside one long transaction', async () => {
    const ctx = setup({ warnDays: 3 });
    await expect(ctx.cron.run()).resolves.toEqual({ created: 0 });

    expect(ctx.steps).toEqual([
      'lock',
      'admins',
      'expiring',
      'expired',
      'pending',
      'create',
      'commit',
      'publish',
    ]);
    const [strings, ...values] = ctx.tx.$queryRaw.mock.calls[0]!;
    expect(strings.join('?').replace(/\s+/g, ' ').trim()).toBe(
      'SELECT pg_try_advisory_xact_lock(?::int4, ?::int4) AS "locked"',
    );
    expect(values).toEqual([CRON_LOCK_NS, CronLockKey.NOTIFICATIONS]);
    expect(ctx.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 120_000,
    });
    expect(ctx.settings.get).toHaveBeenCalledWith('license');

    expect(ctx.tx.adminUser.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role: 'ADMIN', isActive: true, deletedAt: null } }),
    );
    const [[expiringArgs], [expiredArgs]] = ctx.tx.customer.findMany.mock.calls as unknown as [
      { where: Where },
    ][];
    // warnDays 3, hôm nay 08/01 (VN): sắp hết hạn khi hạn trước 12/01 00:00 VN.
    expect(expiringArgs.where).toEqual({
      AND: [
        { deletedAt: null },
        { locked: false, expiresAt: { gt: NOW, lt: new Date('2027-01-11T17:00:00.000Z') } },
      ],
    });
    // Vừa hết hạn: now − 7 ngày < expiresAt ≤ now, chưa khóa, chưa xóa.
    expect(expiredArgs.where).toEqual({
      AND: [
        { deletedAt: null },
        { locked: false, expiresAt: { gt: new Date('2027-01-01T05:00:00.000Z'), lte: NOW } },
      ],
    });
    expect(ctx.tx.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PENDING',
          createdAt: { lt: new Date('2027-01-05T05:00:00.000Z') },
          customer: { deletedAt: null },
        },
      }),
    );
  });

  it('writes one EXPIRING_SOON per recipient: owner and active admins merged, a disabled owner included', async () => {
    const k1 = customer(1, STAFF_A, JAN_10_END);
    const k2 = customer(2, ADMIN_1, JAN_10_END);
    const k3 = customer(3, STAFF_OFF, new Date('2027-01-09T16:59:59.000Z'));
    const ctx = setup({ expiring: [k1, k2, k3] });
    await expect(ctx.cron.run()).resolves.toEqual({ created: 8 });

    const expected = (c: CustomerRow, recipientId: string, at: string) => ({
      recipientId,
      type: 'EXPIRING_SOON',
      customerId: c.id,
      orderId: null,
      title: EXPIRING_SOON_TITLE,
      body: `${c.fullName} (${c.code}) hết hạn lúc ${at}`,
      dedupeKey: `EXPIRING_SOON:${c.id}:${c.expiresAt.toISOString()}`,
    });
    expect(createdData(ctx)).toEqual([
      expected(k1, STAFF_A, '10/01/2027 23:59'),
      expected(k1, ADMIN_1, '10/01/2027 23:59'),
      expected(k1, ADMIN_2, '10/01/2027 23:59'),
      // Người phụ trách là Admin: một bản ghi cho Admin đó.
      expected(k2, ADMIN_1, '10/01/2027 23:59'),
      expected(k2, ADMIN_2, '10/01/2027 23:59'),
      // Người phụ trách đã bị tắt vẫn nhận.
      expected(k3, STAFF_OFF, '09/01/2027 23:59'),
      expected(k3, ADMIN_1, '09/01/2027 23:59'),
      expected(k3, ADMIN_2, '09/01/2027 23:59'),
    ]);
    expect(EXPIRING_SOON_TITLE).toBe('Khách sắp hết hạn');
  });

  it('writes EXPIRED and ORDER_PENDING_LONG for the current owner of the customer and the active admins', async () => {
    const k4 = customer(4, STAFF_B, HOUR_AGO);
    const k5 = customer(5, STAFF_B, JAN_10_END);
    const order: OrderRow = {
      id: '8b3e0000-0000-4000-8000-000000000001',
      transferCode: 'LIC7K2Q9M',
      createdAt: FOUR_DAYS_AGO,
      customer: { id: k5.id, code: k5.code, fullName: k5.fullName, ownerId: STAFF_B },
    };
    const ctx = setup({ admins: [ADMIN_1], expired: [k4], pending: [order] });
    await expect(ctx.cron.run()).resolves.toEqual({ created: 4 });

    expect(createdData(ctx)).toEqual([
      ...[STAFF_B, ADMIN_1].map((recipientId) => ({
        recipientId,
        type: 'EXPIRED',
        customerId: k4.id,
        orderId: null,
        title: EXPIRED_TITLE,
        body: 'Khách 4 (KH000004) hết hạn lúc 08/01/2027 11:00, chưa gia hạn',
        dedupeKey: `EXPIRED:${k4.id}:2027-01-08T04:00:00.000Z`,
      })),
      ...[STAFF_B, ADMIN_1].map((recipientId) => ({
        recipientId,
        type: 'ORDER_PENDING_LONG',
        customerId: k5.id,
        orderId: order.id,
        title: ORDER_PENDING_LONG_TITLE,
        body: 'Đơn LIC7K2Q9M của Khách 5 (KH000005) chờ từ 04/01/2027 09:15',
        dedupeKey: `ORDER_PENDING_LONG:${order.id}`,
      })),
    ]);
    expect(EXPIRED_TITLE).toBe('Khách đã hết hạn');
    expect(ORDER_PENDING_LONG_TITLE).toBe('Đơn chờ thanh toán quá 3 ngày');
  });

  it('publishes exactly the rows just inserted, after the commit', async () => {
    const ctx = setup({ admins: [ADMIN_1], expiring: [customer(1, STAFF_A, JAN_10_END)] });
    const inserted = [{ id: 'only-new', recipientId: ADMIN_1 }];
    ctx.notifications.create.mockResolvedValueOnce(inserted);

    await expect(ctx.cron.run()).resolves.toEqual({ created: 1 });
    expect(ctx.notifications.publish).toHaveBeenCalledTimes(1);
    expect(ctx.notifications.publish).toHaveBeenCalledWith(inserted);
    expect(ctx.steps.slice(-2)).toEqual(['commit', 'publish']);
  });

  it('creates nothing new and publishes an empty list when everything already exists', async () => {
    const ctx = setup({ expiring: [customer(1, STAFF_A, JAN_10_END)] });
    ctx.notifications.create.mockResolvedValueOnce([]);

    await expect(ctx.cron.run()).resolves.toEqual({ created: 0 });
    expect(ctx.notifications.publish).toHaveBeenCalledWith([]);
  });

  it('returns null at once without reading, writing or publishing when another run holds the lock', async () => {
    const ctx = setup({ locked: false, expiring: [customer(1, STAFF_A, JAN_10_END)] });

    await expect(ctx.cron.run()).resolves.toBeNull();
    expect(ctx.steps).toEqual(['lock', 'commit']);
    expect(ctx.tx.adminUser.findMany).not.toHaveBeenCalled();
    expect(ctx.tx.customer.findMany).not.toHaveBeenCalled();
    expect(ctx.notifications.create).not.toHaveBeenCalled();
    expect(ctx.notifications.publish).not.toHaveBeenCalled();
  });

  it('publishes nothing when the transaction fails', async () => {
    const ctx = setup();
    ctx.notifications.create.mockRejectedValueOnce(new Error('db down'));

    await expect(ctx.cron.run()).rejects.toThrow('db down');
    expect(ctx.notifications.publish).not.toHaveBeenCalled();
  });
});

describe('NotificationsCron schedule', () => {
  let logError: jest.SpyInstance;
  let logInfo: jest.SpyInstance;

  beforeEach(() => {
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    logInfo = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs hourly as job "notifications"', () => {
    expect(NOTIFICATIONS_CRON).toBe('0 * * * *');
    expect(NOTIFICATIONS_CRON_JOB).toBe('notifications');
  });

  it('does nothing on bootstrap or on the hourly tick when CRON_ENABLED is false', async () => {
    const ctx = setup({ cronEnabled: false });

    ctx.cron.onApplicationBootstrap();
    await ctx.cron.hourly();

    expect(ctx.cron.bootRun).toBeUndefined();
    expect(ctx.settings.get).not.toHaveBeenCalled();
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('starts one background run on bootstrap without awaiting it, and runs on the hourly tick', async () => {
    const ctx = setup({ expiring: [customer(1, STAFF_A, JAN_10_END)] });

    expect(ctx.cron.onApplicationBootstrap()).toBeUndefined();
    expect(ctx.cron.bootRun).toBeInstanceOf(Promise);
    await ctx.cron.bootRun;
    expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(logInfo).toHaveBeenCalledWith('Đã tạo 3 thông báo.');

    await ctx.cron.hourly();
    expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('logs a skipped run when the lock is held', async () => {
    const ctx = setup({ locked: false });
    await ctx.cron.hourly();
    expect(logInfo).toHaveBeenCalledWith('Bỏ qua lượt tạo thông báo: lượt khác đang chạy.');
    expect(logError).not.toHaveBeenCalled();
  });

  it('only logs an error of the boot run or of a tick, never throwing', async () => {
    const ctx = setup();
    ctx.settings.get.mockRejectedValue(new Error('db down'));

    ctx.cron.onApplicationBootstrap();
    await expect(ctx.cron.bootRun).resolves.toBeUndefined();
    await expect(ctx.cron.hourly()).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledTimes(2);
    expect(logError).toHaveBeenCalledWith('Lượt tạo thông báo lỗi: db down', expect.any(String));
    expect(ctx.notifications.publish).not.toHaveBeenCalled();
  });
});
