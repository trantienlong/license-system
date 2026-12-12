import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AdminRole, CustomerStatusFilter, OrderStatus } from '@license-system/shared';
import { CRON_TX_TIMEOUT_MS, CronLockKey, tryCronLock } from '../../common/cron/cron-lock';
import { CLOCK, type Clock } from '../../common/time/clock';
import { formatVnDateTime } from '../../common/time/vnTime';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { NotificationType, type Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { customerStatusWhere, recentlyExpiredWhere } from '../customers/customer-status';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from './notifications.service';

/** Tên job trong `SchedulerRegistry` và lịch: đầu mỗi giờ. */
export const NOTIFICATIONS_CRON_JOB = 'notifications';
export const NOTIFICATIONS_CRON = '0 * * * *';

/** Đơn chờ tạo trước `now` hơn số giờ này thì nhắc (FR-94: "quá 3 ngày", theo thời điểm). */
export const ORDER_PENDING_LONG_HOURS = 72;
const HOUR_MS = 3_600_000;

export const EXPIRING_SOON_TITLE = 'Khách sắp hết hạn';
export const EXPIRED_TITLE = 'Khách đã hết hạn';
export const ORDER_PENDING_LONG_TITLE = 'Đơn chờ thanh toán quá 3 ngày';

/** Kết quả một lượt: số thông báo thật sự vừa tạo; null khi lượt khác đang giữ khóa. */
export type NotificationsRunResult = { created: number } | null;

type Tx = Prisma.TransactionClient;
type NotificationData = Prisma.NotificationCreateManyInput;

/** Khách cần nhắc: đủ để dựng người nhận và nội dung. */
interface CustomerRef {
  id: string;
  code: string;
  fullName: string;
  ownerId: string;
}

const CUSTOMER_REF_SELECT = {
  id: true,
  code: true,
  fullName: true,
  ownerId: true,
} as const satisfies Prisma.CustomerSelect;

/** Admin đang hoạt động: `role` ADMIN, `isActive` true, chưa xóa (như Story 2.9). */
async function activeAdminIds(tx: Tx): Promise<string[]> {
  const admins = await tx.adminUser.findMany({
    where: { role: AdminRole.ADMIN, isActive: true, deletedAt: null },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  return admins.map((admin) => admin.id);
}

/**
 * Người nhận thông báo về một khách: người phụ trách hiện tại (kể cả khi đang bị tắt) và mọi Admin
 * đang hoạt động, gộp trùng (người phụ trách là Admin thì một bản ghi).
 */
function recipientsOf(customer: Pick<CustomerRef, 'ownerId'>, admins: readonly string[]): string[] {
  return [...new Set([customer.ownerId, ...admins])];
}

/**
 * Tác vụ định kỳ tạo thông báo (Story 5.1, FR-90, FR-91, FR-94; architecture 9): mỗi giờ
 * (`0 * * * *`) và một lượt nền ngay khi api khởi động (`bootRun`, không chặn khởi động).
 * - `EXPIRING_SOON`: khách chưa xóa và `customerStatusWhere(EXPIRING_SOON, now, warnDays)` (chưa
 *   khóa, còn hạn, `daysLeft ≤ warnDays`, kể cả khách dùng thử), cùng điều kiện với thẻ và bộ lọc
 *   "Sắp hết hạn" của danh sách khách. `dedupeKey` `EXPIRING_SOON:{customerId}:{expiresAt ISO}`: gia
 *   hạn đổi `expiresAt` nên lần sắp hết hạn sau có thông báo mới.
 * - `EXPIRED`: khách chưa xóa và `recentlyExpiredWhere(now)` (chưa khóa, hết hạn trong 7 ngày qua).
 *   `dedupeKey` `EXPIRED:{customerId}:{expiresAt ISO}`.
 * - `ORDER_PENDING_LONG`: đơn `PENDING` tạo trước `now − 72 giờ` của khách chưa xóa. `dedupeKey`
 *   `ORDER_PENDING_LONG:{orderId}`.
 *
 * Người nhận: người phụ trách hiện tại của khách (`customer.ownerId`, không phải người tạo đơn) và
 * mọi Admin đang hoạt động, gộp trùng.
 *
 * Phạm vi (AGENTS.md quy tắc 1): cron là tác vụ hệ thống, không có người gọi để dựng
 * `CustomerScopeService.customerWhere`. Phạm vi được bảo đảm bằng cách chọn người nhận: STAFF chỉ
 * nhận thông báo về khách mình đang phụ trách (`ownerId` = chính mình, đúng phạm vi STAFF của
 * `customerWhere`), Admin thấy mọi khách chưa xóa. Khi đọc và khi đẩy realtime,
 * `NotificationsService` lọc lại qua `visibleWhere` (`CustomerScopeService`), nên thông báo về khách
 * đã chuyển cho người khác không còn hiện với người phụ trách cũ.
 *
 * Một lượt chạy trong một transaction tương tác giữ `pg_try_advisory_xact_lock` của cron
 * (`tryCronLock`): lượt khác đang chạy thì trả null ngay, không ghi gì. Ghi qua
 * `NotificationsService.create` (bỏ dòng trùng `(recipientId, dedupeKey)`), đẩy `publish` sau commit
 * chỉ với dòng thật sự vừa chèn. `now` lấy từ `CLOCK`, `warnDays` đọc lại mỗi lượt. Không ghi nhật ký
 * (không có người thao tác, không đổi dữ liệu nghiệp vụ). `CRON_ENABLED` false thì handler và lượt
 * khởi động không làm gì (job vẫn có trong `SchedulerRegistry`).
 */
@Injectable()
export class NotificationsCron implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotificationsCron.name);

  /** Lượt chạy nền khi khởi động; undefined khi cron tắt. Không bao giờ reject (lỗi chỉ ghi log). */
  bootRun: Promise<void> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Lượt chạy khi khởi động: không await, để api lên ngay cả khi lượt này chậm hoặc lỗi. */
  onApplicationBootstrap(): void {
    if (!this.env.CRON_ENABLED) {
      return;
    }
    this.bootRun = this.tick();
  }

  @Cron(NOTIFICATIONS_CRON, { name: NOTIFICATIONS_CRON_JOB })
  async hourly(): Promise<void> {
    if (!this.env.CRON_ENABLED) {
      return;
    }
    await this.tick();
  }

  /**
   * Một lượt tạo thông báo. Public để e2e gọi trực tiếp (không phụ thuộc `CRON_ENABLED`). Trả số
   * thông báo vừa tạo, hoặc null khi lượt khác đang giữ khóa (không ghi, không phát).
   */
  async run(): Promise<NotificationsRunResult> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const created = await this.prisma.$transaction(
      async (tx) => {
        if (!(await tryCronLock(tx, CronLockKey.NOTIFICATIONS))) {
          return null;
        }
        const admins = await activeAdminIds(tx);
        const data = [
          ...(await this.expiringSoon(tx, now, warnDays, admins)),
          ...(await this.expired(tx, now, admins)),
          ...(await this.pendingLong(tx, now, admins)),
        ];
        return this.notifications.create(tx, data);
      },
      { timeout: CRON_TX_TIMEOUT_MS },
    );
    if (created === null) {
      return null;
    }
    await this.notifications.publish(created);
    return { created: created.length };
  }

  /** Lượt chạy của lịch và lúc khởi động: mọi lỗi chỉ ghi log, không ném ra ngoài. */
  private async tick(): Promise<void> {
    try {
      const result = await this.run();
      if (result === null) {
        this.logger.log('Bỏ qua lượt tạo thông báo: lượt khác đang chạy.');
      } else {
        this.logger.log(`Đã tạo ${result.created} thông báo.`);
      }
    } catch (err) {
      this.logger.error(
        `Lượt tạo thông báo lỗi: ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
    }
  }

  private async expiringSoon(
    tx: Tx,
    now: Date,
    warnDays: number,
    admins: readonly string[],
  ): Promise<NotificationData[]> {
    const customers = await tx.customer.findMany({
      where: {
        AND: [
          { deletedAt: null },
          customerStatusWhere(CustomerStatusFilter.EXPIRING_SOON, now, warnDays),
        ],
      },
      select: { ...CUSTOMER_REF_SELECT, expiresAt: true },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    });
    return customers.flatMap((customer) => {
      const expiresAt = customer.expiresAt!;
      return recipientsOf(customer, admins).map((recipientId) => ({
        recipientId,
        type: NotificationType.EXPIRING_SOON,
        customerId: customer.id,
        orderId: null,
        title: EXPIRING_SOON_TITLE,
        body: `${customer.fullName} (${customer.code}) hết hạn lúc ${formatVnDateTime(expiresAt)}`,
        dedupeKey: `${NotificationType.EXPIRING_SOON}:${customer.id}:${expiresAt.toISOString()}`,
      }));
    });
  }

  private async expired(tx: Tx, now: Date, admins: readonly string[]): Promise<NotificationData[]> {
    const customers = await tx.customer.findMany({
      where: { AND: [{ deletedAt: null }, recentlyExpiredWhere(now)] },
      select: { ...CUSTOMER_REF_SELECT, expiresAt: true },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    });
    return customers.flatMap((customer) => {
      const expiresAt = customer.expiresAt!;
      return recipientsOf(customer, admins).map((recipientId) => ({
        recipientId,
        type: NotificationType.EXPIRED,
        customerId: customer.id,
        orderId: null,
        title: EXPIRED_TITLE,
        body:
          `${customer.fullName} (${customer.code}) hết hạn lúc ${formatVnDateTime(expiresAt)}, ` +
          'chưa gia hạn',
        dedupeKey: `${NotificationType.EXPIRED}:${customer.id}:${expiresAt.toISOString()}`,
      }));
    });
  }

  private async pendingLong(
    tx: Tx,
    now: Date,
    admins: readonly string[],
  ): Promise<NotificationData[]> {
    const orders = await tx.order.findMany({
      where: {
        status: OrderStatus.PENDING,
        createdAt: { lt: new Date(now.getTime() - ORDER_PENDING_LONG_HOURS * HOUR_MS) },
        customer: { deletedAt: null },
      },
      select: {
        id: true,
        transferCode: true,
        createdAt: true,
        customer: { select: CUSTOMER_REF_SELECT },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return orders.flatMap(({ customer, ...order }) =>
      recipientsOf(customer, admins).map((recipientId) => ({
        recipientId,
        type: NotificationType.ORDER_PENDING_LONG,
        customerId: customer.id,
        orderId: order.id,
        title: ORDER_PENDING_LONG_TITLE,
        body:
          `Đơn ${order.transferCode} của ${customer.fullName} (${customer.code}) chờ từ ` +
          formatVnDateTime(order.createdAt),
        dedupeKey: `${NotificationType.ORDER_PENDING_LONG}:${order.id}`,
      })),
    );
  }
}
