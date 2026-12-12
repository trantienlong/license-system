import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  EXPORT_MAX_ROWS,
  CustomerStatusFilter,
  ErrorCode,
  NOTIFICATION_TYPE_LABELS,
  NotificationEvent,
  type NotificationItem,
  type NotificationListQuery,
  type NotificationLoginSummary,
  type NotificationUnreadCount,
  type Paginated,
} from '@license-system/shared';
import type { Response } from 'express';
import { AdminUserCache } from '../../common/auth/admin-user.cache';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import { customerStatusWhere, recentlyExpiredWhere } from '../customers/customer-status';
import { SettingsService } from '../settings/settings.service';
import { NotificationsGateway } from './notifications.gateway';

const ITEM_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  customerId: true,
  orderId: true,
  readAt: true,
  createdAt: true,
  customer: { select: { id: true, code: true, fullName: true } },
} as const satisfies Prisma.NotificationSelect;

type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof ITEM_SELECT }>;

/** Mới nhất trước; cùng thời điểm thì `id` giảm dần. */
const LIST_ORDER_BY: Prisma.NotificationOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** Cột của file `thong-bao`. */
const EXPORT_COLUMNS: readonly ExportColumn<NotificationItem>[] = [
  { header: 'Thời gian', width: 18, type: 'datetime', value: (item) => new Date(item.createdAt) },
  { header: 'Loại', width: 22, value: (item) => NOTIFICATION_TYPE_LABELS[item.type] },
  { header: 'Tiêu đề', width: 32, value: (item) => item.title },
  { header: 'Nội dung', width: 60, value: (item) => item.body },
  { header: 'Mã khách', width: 12, value: (item) => item.customer?.code ?? null },
  { header: 'Khách', width: 28, value: (item) => item.customer?.fullName ?? null },
  {
    header: 'Đã đọc lúc',
    width: 18,
    type: 'datetime',
    value: (item) => (item.readAt === null ? null : new Date(item.readAt)),
  },
];

/** Dòng vừa chèn bởi `create`: đủ để `publish` đẩy realtime sau commit. */
export interface CreatedNotification {
  id: string;
  recipientId: string;
}

/** Nơi ghi được thông báo: transaction của người gọi hoặc `PrismaService`. */
export type NotificationWriter = Pick<Prisma.TransactionClient, 'notification'>;

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function toItem(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    customerId: row.customerId,
    orderId: row.orderId,
    customer: row.customer,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Thông báo web admin (Story 5.2, FR-92; architecture 7.1, 9). Mọi người (kể cả ADMIN) chỉ thấy
 * thông báo có `recipientId` là mình. Thông báo gắn khách chỉ hiện, được đếm, được đánh dấu khi khách
 * còn trong phạm vi của người nhận (`CustomerScopeService.customerWhere`: chưa xóa mềm, STAFF thì
 * đang phụ trách); thông báo không gắn khách luôn hiện. Cùng một điều kiện (`visibleWhere`) cho danh
 * sách, số chưa đọc, đánh dấu đã đọc và sự kiện realtime. Ngoài điều kiện thì 404 như không tồn tại.
 * Đánh dấu đã đọc không ghi nhật ký: chỉ đổi trạng thái riêng của người nhận, không phải dữ liệu
 * nghiệp vụ.
 */
/** Bộ lọc tùy chọn của danh sách và file Excel thông báo (Story 5.3). */
type NotificationFilters = Pick<NotificationListQuery, 'type' | 'read'>;

/** Điều kiện của bộ lọc loại và đã đọc / chưa đọc; rỗng khi không lọc (giữ điều kiện của Story 5.2). */
function filterWhere(filters: NotificationFilters): Prisma.NotificationWhereInput {
  const where: Prisma.NotificationWhereInput = {};
  if (filters.type) {
    where.type = filters.type;
  }
  if (filters.read !== undefined) {
    where.readAt = filters.read ? { not: null } : null;
  }
  return where;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly users: AdminUserCache,
    private readonly gateway: NotificationsGateway,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly exports: ExportService,
  ) {}

  /**
   * Trang thông báo của `user`, mới nhất trước. Lọc tùy chọn (Story 5.3) theo loại và đã đọc /
   * chưa đọc, ghép vào điều kiện thấy được; không lọc thì điều kiện như Story 5.2.
   */
  async list(user: ScopeUser, query: NotificationListQuery): Promise<Paginated<NotificationItem>> {
    const where = this.visibleWhere(user, filterWhere(query));
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: LIST_ORDER_BY,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: ITEM_SELECT,
      }),
    ]);
    return { items: rows.map(toItem), total, page: query.page, pageSize: query.pageSize };
  }

  /**
   * `GET /notifications?format=xlsx` (Story 6.1): file `thong-bao` của mọi thông báo `user` thấy được
   * và khớp bộ lọc loại / đã đọc của Story 5.3 (`visibleWhere` với `filterWhere`, như danh sách), mới
   * nhất trước. Chụp danh sách id trước (tối đa `EXPORT_MAX_ROWS` + 1: vượt thì 413 trước khi gửi
   * byte nào), đọc chi tiết theo lô trong số id đã chụp. Không đánh dấu đã đọc.
   */
  async export(user: ScopeUser, res: Response, filters: NotificationFilters = {}): Promise<void> {
    const snapshot = await this.prisma.notification.findMany({
      where: this.visibleWhere(user, filterWhere(filters)),
      orderBy: LIST_ORDER_BY,
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    await this.exports.stream(res, {
      fileName: 'thong-bao',
      sheetName: 'Thông báo',
      columns: EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id),
        async (chunk) => {
          const rows = await this.prisma.notification.findMany({
            where: this.visibleWhere(user, { id: { in: chunk } }),
            select: ITEM_SELECT,
          });
          return rows.map(toItem);
        },
        (item) => item.id,
      ),
    });
  }

  /**
   * Số khách cho hộp thoại tóm tắt khi đăng nhập (Story 5.3, FR-93; architecture 9), trong phạm vi
   * của `user` (`CustomerScopeService.customerWhere`: chưa xóa mềm, STAFF thì đang phụ trách).
   * `expiringSoon` cùng điều kiện với thẻ "Sắp hết hạn" của danh sách khách
   * (`customerStatusWhere(EXPIRING_SOON)` với `warnDays` của cấu hình); `expired` cùng điều kiện với
   * thông báo `EXPIRED` của cron (`recentlyExpiredWhere`). Chỉ đọc, không ghi nhật ký.
   */
  async loginSummary(user: ScopeUser): Promise<NotificationLoginSummary> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const [expiringSoon, expired] = await this.prisma.$transaction([
      this.prisma.customer.count({
        where: this.scope.customerWhere(
          user,
          customerStatusWhere(CustomerStatusFilter.EXPIRING_SOON, now, warnDays),
        ),
      }),
      this.prisma.customer.count({
        where: this.scope.customerWhere(user, recentlyExpiredWhere(now)),
      }),
    ]);
    return { expiringSoon, expired };
  }

  async unreadCount(user: ScopeUser): Promise<NotificationUnreadCount> {
    const unread = await this.prisma.notification.count({
      where: this.visibleWhere(user, { readAt: null }),
    });
    return { unread };
  }

  /**
   * Đánh dấu một thông báo đã đọc. Đã đọc rồi thì giữ nguyên `readAt`. Của người khác, ngoài phạm
   * vi, không tồn tại, id sai dạng: 404 (id sai dạng không chạm DB). Số chưa đọc đổi thì phát
   * `notification:count` cho mọi socket của người gọi.
   */
  async markRead(user: ScopeUser, rawId: string): Promise<NotificationUnreadCount> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    const { count } = await this.prisma.notification.updateMany({
      where: this.visibleWhere(user, { id, readAt: null }),
      data: { readAt: this.clock.now() },
    });
    if (count === 0) {
      const found = await this.prisma.notification.findFirst({
        where: this.visibleWhere(user, { id }),
        select: { id: true },
      });
      if (!found) {
        throw notFound();
      }
    }
    return this.countAfterWrite(user, count);
  }

  /** Đánh dấu mọi thông báo thấy được của `user` đã đọc. */
  async markAllRead(user: ScopeUser): Promise<NotificationUnreadCount> {
    const { count } = await this.prisma.notification.updateMany({
      where: this.visibleWhere(user, { readAt: null }),
      data: { readAt: this.clock.now() },
    });
    return this.countAfterWrite(user, count);
  }

  /**
   * Đường ghi dùng chung (Story 5.1: cron, xác nhận đơn): chèn trong transaction của người gọi, bỏ
   * dòng trùng `(recipientId, dedupeKey)`, trả đúng các dòng vừa chèn. Sau commit, người gọi đưa kết
   * quả cho `publish` để đẩy realtime.
   */
  async create(
    client: NotificationWriter,
    data: Prisma.NotificationCreateManyInput[],
  ): Promise<CreatedNotification[]> {
    if (data.length === 0) {
      return [];
    }
    return client.notification.createManyAndReturn({
      data,
      skipDuplicates: true,
      select: { id: true, recipientId: true },
    });
  }

  /**
   * Đẩy realtime các thông báo vừa ghi (gọi sau commit): mỗi người nhận một lượt `notification:new`
   * cho từng thông báo (cũ trước) rồi một `notification:count`. Bỏ qua người nhận không còn hoạt động
   * và thông báo ngoài phạm vi của người nhận (cùng điều kiện với danh sách). Lỗi chỉ ghi log: dữ
   * liệu đã commit, chuông sẽ tải lại khi kết nối lại.
   */
  async publish(rows: readonly CreatedNotification[]): Promise<void> {
    const byRecipient = new Map<string, string[]>();
    for (const row of rows) {
      const ids = byRecipient.get(row.recipientId);
      if (ids) {
        ids.push(row.id);
      } else {
        byRecipient.set(row.recipientId, [row.id]);
      }
    }
    for (const [recipientId, ids] of byRecipient) {
      try {
        await this.publishTo(recipientId, ids);
      } catch (err) {
        this.logger.error(
          `Không đẩy được thông báo realtime cho ${recipientId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async publishTo(recipientId: string, ids: string[]): Promise<void> {
    const recipient = await this.users.get(recipientId);
    if (!recipient || !recipient.isActive || recipient.deletedAt !== null) {
      return;
    }
    const rows = await this.prisma.notification.findMany({
      where: this.visibleWhere(recipient, { id: { in: ids } }),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: ITEM_SELECT,
    });
    if (rows.length === 0) {
      return;
    }
    for (const row of rows) {
      this.gateway.emitToUser(recipient.id, NotificationEvent.NEW, { notification: toItem(row) });
    }
    this.gateway.emitToUser(
      recipient.id,
      NotificationEvent.COUNT,
      await this.unreadCount(recipient),
    );
  }

  /** Số chưa đọc sau khi đánh dấu; chỉ phát `notification:count` khi có dòng đổi. */
  private async countAfterWrite(
    user: ScopeUser,
    changed: number,
  ): Promise<NotificationUnreadCount> {
    const unread = await this.unreadCount(user);
    if (changed > 0) {
      this.gateway.emitToUser(user.id, NotificationEvent.COUNT, unread);
    }
    return unread;
  }

  /** Thông báo `user` thấy được: của chính mình, không gắn khách hoặc khách còn trong phạm vi. */
  private visibleWhere(
    user: ScopeUser,
    extra: Prisma.NotificationWhereInput = {},
  ): Prisma.NotificationWhereInput {
    return {
      AND: [
        { recipientId: user.id },
        { OR: [{ customerId: null }, { customer: this.scope.customerWhere(user) }] },
        extra,
      ],
    };
  }
}
