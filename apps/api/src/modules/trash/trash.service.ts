import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_ROLE_LABELS,
  type AdminMe,
  AdminRole,
  AuditAction,
  AuditEntityType,
  DISCOUNT_TYPE_LABELS,
  DiscountType,
  EXPORT_MAX_ROWS,
  ErrorCode,
  type Paginated,
  type StaffInUseDetails,
  StaffReference,
  type TrashAnnouncementItem,
  type TrashCustomerItem,
  type TrashDiscountItem,
  type TrashItem,
  type TrashList,
  type TrashListQuery,
  type TrashParams,
  type TrashPlanItem,
  type TrashStaffItem,
  TrashType,
  formatDuration,
  formatVnd,
  trashAnnouncementTargetText,
} from '@license-system/shared';
import type { Response } from 'express';
import { AuditService } from '../../common/audit/audit.service';
import { AdminUserCache } from '../../common/auth/admin-user.cache';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { parseUuid } from '../../common/validation/uuid';
import { type Prisma, SessionEndReason } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { lockUserTokens } from '../admin-auth/refresh-tokens.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { lockPlans } from '../plans/plans.service';

/** Xóa sau đứng trước; cùng thời điểm thì `id` giảm dần (thứ tự luôn xác định). */
function trashOrder() {
  return [{ deletedAt: 'desc' as const }, { id: 'desc' as const }];
}

/** Bản ghi đã xóa mềm (đang ở thùng rác). */
const IN_TRASH = { deletedAt: { not: null } } as const;

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function forbidden(): AppException {
  return new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
}

function usernameTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.USERNAME_TAKEN);
}

function codeTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.DISCOUNT_CODE_TAKEN);
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

/**
 * id của URL ở dạng chữ thường như trong DB (`entityId`, `customerId` của nhật ký, khóa
 * `lockUserTokens` và cache của guard khớp id đó). Không phải UUID thì 404 trước khi chạm DB.
 */
function parseTrashId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

/**
 * STAFF (và mọi vai trò khác ADMIN, fail closed) chỉ có thùng rác khách của mình (PRD mục 3): loại
 * khác 403 trước khi chạm DB.
 */
function assertTypeAllowed(user: AdminMe, type: TrashType): void {
  if (user.role !== AdminRole.ADMIN && type !== TrashType.CUSTOMER) {
    throw forbidden();
  }
}

/** Mốc ISO của DB thành `Date` cho ô ngày giờ của file; null là ô trống. */
function dateOrNull(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

/** Cột "Ngày xóa" (giờ VN) của mọi loại, cuối file. */
const DELETED_AT_COLUMN: ExportColumn<TrashItem> = {
  header: 'Ngày xóa',
  width: 18,
  type: 'datetime',
  value: (item) => new Date(item.deletedAt),
};

const CUSTOMER_COLUMNS: readonly ExportColumn<TrashCustomerItem>[] = [
  { header: 'Mã', width: 12, value: (item) => item.code },
  { header: 'Họ tên', width: 28, value: (item) => item.fullName },
  { header: 'Username', width: 20, value: (item) => item.username },
  { header: 'Hết hạn', width: 18, type: 'datetime', value: (item) => dateOrNull(item.expiresAt) },
];

/** Cột Người phụ trách chỉ ADMIN có (dòng của STAFF không có khóa `owner`). */
const ADMIN_CUSTOMER_COLUMNS: readonly ExportColumn<TrashCustomerItem>[] = [
  ...CUSTOMER_COLUMNS,
  { header: 'Người phụ trách', width: 24, value: (item) => item.owner?.fullName ?? null },
];

const STAFF_COLUMNS: readonly ExportColumn<TrashStaffItem>[] = [
  { header: 'Họ tên', width: 28, value: (item) => item.fullName },
  { header: 'Username', width: 20, value: (item) => item.username },
  { header: 'Vai trò', width: 14, value: (item) => ADMIN_ROLE_LABELS[item.role] },
  DELETED_AT_COLUMN,
];

const PLAN_COLUMNS: readonly ExportColumn<TrashPlanItem>[] = [
  { header: 'Tên', width: 28, value: (item) => item.name },
  {
    header: 'Thời hạn',
    width: 14,
    value: (item) => formatDuration(item.durationValue, item.durationUnit),
  },
  { header: 'Giá', width: 16, type: 'money', value: (item) => item.price },
  DELETED_AT_COLUMN,
];

/** Giá trị của mã: `15%` hoặc số tiền dạng `50.000 ₫`. */
export function discountValueText(item: Pick<TrashDiscountItem, 'type' | 'value'>): string {
  return item.type === DiscountType.PERCENT ? `${item.value}%` : formatVnd(item.value);
}

const DISCOUNT_COLUMNS: readonly ExportColumn<TrashDiscountItem>[] = [
  { header: 'Mã', width: 16, value: (item) => item.code },
  { header: 'Loại', width: 14, value: (item) => DISCOUNT_TYPE_LABELS[item.type] },
  { header: 'Giá trị', width: 16, value: (item) => discountValueText(item) },
  DELETED_AT_COLUMN,
];

const ANNOUNCEMENT_COLUMNS: readonly ExportColumn<TrashAnnouncementItem>[] = [
  { header: 'Tiêu đề', width: 32, value: (item) => item.title },
  { header: 'Đối tượng', width: 28, value: (item) => trashAnnouncementTargetText(item) },
  { header: 'Bắt đầu', width: 18, type: 'datetime', value: (item) => new Date(item.startsAt) },
  { header: 'Kết thúc', width: 18, type: 'datetime', value: (item) => dateOrNull(item.endsAt) },
  DELETED_AT_COLUMN,
];

const PERSON_SELECT = { select: { id: true, fullName: true } } as const;

const CUSTOMER_SELECT = {
  id: true,
  code: true,
  fullName: true,
  username: true,
  expiresAt: true,
  deletedAt: true,
} as const satisfies Prisma.CustomerSelect;

const ADMIN_CUSTOMER_SELECT = {
  ...CUSTOMER_SELECT,
  owner: PERSON_SELECT,
} as const satisfies Prisma.CustomerSelect;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof CUSTOMER_SELECT }> &
  Partial<Pick<Prisma.CustomerGetPayload<{ select: typeof ADMIN_CUSTOMER_SELECT }>, 'owner'>>;

const STAFF_SELECT = {
  id: true,
  fullName: true,
  username: true,
  role: true,
  deletedAt: true,
} as const satisfies Prisma.AdminUserSelect;

const PLAN_SELECT = {
  id: true,
  name: true,
  durationValue: true,
  durationUnit: true,
  price: true,
  sortOrder: true,
  isDefaultRenewal: true,
  deletedAt: true,
} as const satisfies Prisma.PlanSelect;

const DISCOUNT_SELECT = {
  id: true,
  code: true,
  type: true,
  value: true,
  usedCount: true,
  deletedAt: true,
} as const satisfies Prisma.DiscountCodeSelect;

const ANNOUNCEMENT_SELECT = {
  id: true,
  title: true,
  target: true,
  planId: true,
  startsAt: true,
  endsAt: true,
  deletedAt: true,
} as const satisfies Prisma.AnnouncementSelect;

type AnnouncementRow = Prisma.AnnouncementGetPayload<{ select: typeof ANNOUNCEMENT_SELECT }>;

/** `deletedAt` của bản ghi trong thùng rác (luôn có; chuỗi rỗng không bao giờ xảy ra). */
function deletedAtOf(row: { deletedAt: Date | null }): string {
  return row.deletedAt?.toISOString() ?? '';
}

function toCustomerItem(row: CustomerRow): TrashCustomerItem {
  const item: TrashCustomerItem = {
    id: row.id,
    deletedAt: deletedAtOf(row),
    code: row.code,
    fullName: row.fullName,
    username: row.username,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
  // STAFF không nhận khóa `owner` (PRD mục 3), không phải giá trị null.
  if (row.owner) {
    item.owner = { id: row.owner.id, fullName: row.owner.fullName };
  }
  return item;
}

/**
 * Một loại của thùng rác: đếm, id theo thứ tự (trang hoặc ảnh chụp cho file), đọc chi tiết theo
 * tập id (chỉ bản ghi còn trong thùng rác và trong phạm vi), cột của file Excel.
 */
interface TrashKind<Item extends TrashItem> {
  columns: readonly ExportColumn<Item>[];
  count(): Promise<number>;
  ids(skip: number, take: number): Promise<string[]>;
  load(ids: string[]): Promise<Item[]>;
}

/** Số dòng đã xóa từng bảng, cho `before` của nhật ký `*_PURGE`. */
type DeletedCounts = Record<string, number>;

/**
 * Thùng rác (Story 7.1, FR-125, FR-126): danh sách bản ghi đã xóa mềm theo loại, khôi phục, xóa vĩnh
 * viễn. Khách đi qua `CustomerScopeService` với `includeDeleted` (STAFF chỉ khách mình phụ trách;
 * ngoài phạm vi, chưa xóa, không có, id sai dạng: 404); STAFF với loại khác khách nhận 403 trước khi
 * chạm DB. Mọi thao tác ghi chạy trong một transaction có khóa dòng (khách, mã: `SELECT … FOR
 * UPDATE`; nhân viên: `lockUserTokens`; gói: `lockPlans`), ghi đúng một dòng nhật ký `*_RESTORE` /
 * `*_PURGE` trong cùng transaction. Khôi phục không đổi gì khác ngoài `deletedAt` (gói: thêm
 * `sortOrder` cuối danh sách, bỏ cờ mặc định nếu gói khác đang giữ cờ); khôi phục khách kết thúc mọi
 * phiên đang mở với `ACCOUNT_DELETED`. Trùng username / mã với bản ghi chưa xóa: 409 (kiểm trước,
 * bắt `P2002` khi chạy song song). Không bao giờ xóa hay sửa `AuditLog`, `TrialDeviceUsage`, không
 * trả lại `usedCount` của mã giảm giá.
 */
@Injectable()
export class TrashService {
  private readonly logger = new Logger(TrashService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly users: AdminUserCache,
    private readonly exports: ExportService,
    @Inject(FILE_STORAGE) private readonly files: FileStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Một trang bản ghi đã xóa mềm của `query.type` trong phạm vi, xóa sau đứng trước. */
  async list(query: TrashListQuery, user: AdminMe): Promise<TrashList> {
    assertTypeAllowed(user, query.type);
    return this.forKind<Promise<TrashList>>(query.type, user, (kind) => pageOf(kind, query));
  }

  /**
   * `GET /trash?format=xlsx`: file `thung-rac` của mọi bản ghi của `query.type` mà danh sách trả
   * (cùng phạm vi, cùng thứ tự; bỏ qua `page`, `pageSize`). Chụp danh sách id trước (tối đa
   * `EXPORT_MAX_ROWS` + 1: vượt thì 413 trước khi gửi byte nào), rồi đọc chi tiết theo lô.
   */
  async export(query: TrashListQuery, user: AdminMe, res: Response): Promise<void> {
    assertTypeAllowed(user, query.type);
    await this.forKind<Promise<void>>(query.type, user, async (kind) => {
      const ids = await kind.ids(0, EXPORT_MAX_ROWS + 1);
      this.exports.assertWithinLimit(ids.length);
      await this.exports.stream(res, {
        fileName: 'thung-rac',
        sheetName: 'Thùng rác',
        columns: kind.columns,
        rowsIterator: rowsInIdOrder(
          ids,
          (chunk) => kind.load(chunk),
          (item) => item.id,
        ),
      });
    });
  }

  /** Khôi phục bản ghi đã xóa mềm về nguyên trạng. STAFF chỉ khách của mình (loại khác 403). */
  async restore(params: TrashParams, user: AdminMe): Promise<void> {
    assertTypeAllowed(user, params.type);
    const id = parseTrashId(params.id);
    switch (params.type) {
      case TrashType.CUSTOMER:
        return this.restoreCustomer(id, user);
      case TrashType.STAFF:
        return this.restoreStaff(id);
      case TrashType.PLAN:
        return this.restorePlan(id);
      case TrashType.DISCOUNT:
        return this.restoreDiscountCode(id);
      case TrashType.ANNOUNCEMENT:
        return this.restoreAnnouncement(id, user);
    }
  }

  /**
   * Xóa vĩnh viễn bản ghi đã xóa mềm (chỉ ADMIN: controller có `@Roles(ADMIN)`, ở đây chặn thêm,
   * fail closed). Bản ghi còn bị trỏ tới thì 409, bản ghi vẫn ở thùng rác.
   */
  async purge(params: TrashParams, user: AdminMe): Promise<void> {
    if (user.role !== AdminRole.ADMIN) {
      throw forbidden();
    }
    const id = parseTrashId(params.id);
    switch (params.type) {
      case TrashType.CUSTOMER:
        return this.purgeCustomer(id, user);
      case TrashType.STAFF:
        return this.purgeStaff(id, user);
      case TrashType.PLAN:
        return this.purgePlan(id, user);
      case TrashType.DISCOUNT:
        return this.purgeDiscountCode(id, user);
      case TrashType.ANNOUNCEMENT:
        return this.purgeAnnouncement(id, user);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Danh sách theo loại

  private forKind<R>(
    type: TrashType,
    user: AdminMe,
    use: <Item extends TrashItem>(kind: TrashKind<Item>) => R,
  ): R {
    switch (type) {
      case TrashType.CUSTOMER:
        return use(this.customerKind(user));
      case TrashType.STAFF:
        return use(this.staffKind());
      case TrashType.PLAN:
        return use(this.planKind());
      case TrashType.DISCOUNT:
        return use(this.discountKind());
      case TrashType.ANNOUNCEMENT:
        return use(this.announcementKind(user));
    }
  }

  private customerKind(user: AdminMe): TrashKind<TrashCustomerItem> {
    const isAdmin = user.role === AdminRole.ADMIN;
    const where = (extra: Prisma.CustomerWhereInput = {}) =>
      this.scope.customerWhere(user, { AND: [IN_TRASH, extra] }, { includeDeleted: true });
    return {
      columns: [...(isAdmin ? ADMIN_CUSTOMER_COLUMNS : CUSTOMER_COLUMNS), DELETED_AT_COLUMN],
      count: () => this.prisma.customer.count({ where: where() }),
      ids: async (skip, take) =>
        (
          await this.prisma.customer.findMany({
            where: where(),
            orderBy: trashOrder(),
            skip,
            take,
            select: { id: true },
          })
        ).map((row) => row.id),
      load: async (ids) => {
        const rows: CustomerRow[] = await this.prisma.customer.findMany({
          where: where({ id: { in: ids } }),
          select: isAdmin ? ADMIN_CUSTOMER_SELECT : CUSTOMER_SELECT,
        });
        return rows.map(toCustomerItem);
      },
    };
  }

  private staffKind(): TrashKind<TrashStaffItem> {
    return {
      columns: STAFF_COLUMNS,
      count: () => this.prisma.adminUser.count({ where: IN_TRASH }),
      ids: async (skip, take) =>
        (
          await this.prisma.adminUser.findMany({
            where: IN_TRASH,
            orderBy: trashOrder(),
            skip,
            take,
            select: { id: true },
          })
        ).map((row) => row.id),
      load: async (ids) => {
        const rows = await this.prisma.adminUser.findMany({
          where: { ...IN_TRASH, id: { in: ids } },
          select: STAFF_SELECT,
        });
        return rows.map((row) => ({
          id: row.id,
          deletedAt: deletedAtOf(row),
          fullName: row.fullName,
          username: row.username,
          role: row.role,
        }));
      },
    };
  }

  private planKind(): TrashKind<TrashPlanItem> {
    return {
      columns: PLAN_COLUMNS,
      count: () => this.prisma.plan.count({ where: IN_TRASH }),
      ids: async (skip, take) =>
        (
          await this.prisma.plan.findMany({
            where: IN_TRASH,
            orderBy: trashOrder(),
            skip,
            take,
            select: { id: true },
          })
        ).map((row) => row.id),
      load: async (ids) => {
        const rows = await this.prisma.plan.findMany({
          where: { ...IN_TRASH, id: { in: ids } },
          select: PLAN_SELECT,
        });
        return rows.map((row) => ({
          id: row.id,
          deletedAt: deletedAtOf(row),
          name: row.name,
          durationValue: row.durationValue,
          durationUnit: row.durationUnit,
          price: row.price,
        }));
      },
    };
  }

  private discountKind(): TrashKind<TrashDiscountItem> {
    return {
      columns: DISCOUNT_COLUMNS,
      count: () => this.prisma.discountCode.count({ where: IN_TRASH }),
      ids: async (skip, take) =>
        (
          await this.prisma.discountCode.findMany({
            where: IN_TRASH,
            orderBy: trashOrder(),
            skip,
            take,
            select: { id: true },
          })
        ).map((row) => row.id),
      load: async (ids) => {
        const rows = await this.prisma.discountCode.findMany({
          where: { ...IN_TRASH, id: { in: ids } },
          select: DISCOUNT_SELECT,
        });
        return rows.map((row) => ({
          id: row.id,
          deletedAt: deletedAtOf(row),
          code: row.code,
          type: row.type,
          value: row.value,
        }));
      },
    };
  }

  private announcementKind(user: AdminMe): TrashKind<TrashAnnouncementItem> {
    const where = (extra: Prisma.AnnouncementWhereInput = {}) =>
      this.scope.announcementWhere(user, { AND: [IN_TRASH, extra] }, { includeDeleted: true });
    return {
      columns: ANNOUNCEMENT_COLUMNS,
      count: () => this.prisma.announcement.count({ where: where() }),
      ids: async (skip, take) =>
        (
          await this.prisma.announcement.findMany({
            where: where(),
            orderBy: trashOrder(),
            skip,
            take,
            select: { id: true },
          })
        ).map((row) => row.id),
      load: async (ids) => {
        const rows = await this.prisma.announcement.findMany({
          where: where({ id: { in: ids } }),
          select: ANNOUNCEMENT_SELECT,
        });
        return this.toAnnouncementItems(rows);
      },
    };
  }

  /** Thêm tên gói (đọc theo tập id, kể cả gói đã xóa mềm: bảng không có quan hệ Prisma). */
  private async toAnnouncementItems(
    rows: readonly AnnouncementRow[],
  ): Promise<TrashAnnouncementItem[]> {
    const planIds = [...new Set(rows.flatMap((row) => (row.planId === null ? [] : [row.planId])))];
    const plans =
      planIds.length === 0
        ? []
        : await this.prisma.plan.findMany({
            where: { id: { in: planIds } },
            select: { id: true, name: true },
          });
    const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));
    return rows.map((row) => ({
      id: row.id,
      deletedAt: deletedAtOf(row),
      title: row.title,
      target: row.target,
      planName: row.planId === null ? null : (planNames.get(row.planId) ?? null),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
    }));
  }

  // ---------------------------------------------------------------------------------------------
  // Khách

  /**
   * Khóa dòng khách (`SELECT … FOR UPDATE`) rồi đọc lại trong phạm vi của `user`, kể cả đã xóa mềm,
   * chỉ khi đang ở thùng rác. Không có, chưa xóa, ngoài phạm vi: 404 (transaction rollback).
   */
  private async lockTrashedCustomer(tx: Prisma.TransactionClient, user: AdminMe, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const row = await tx.customer.findFirst({
      where: this.scope.customerWhere(user, { id, ...IN_TRASH }, { includeDeleted: true }),
      select: { id: true, code: true, fullName: true, username: true, deletedAt: true },
    });
    if (!row) {
      throw notFound();
    }
    return row;
  }

  /**
   * Khôi phục khách (FR-126): chỉ `deletedAt` về null (hạn, số máy, khóa, gói, người phụ trách, thiết
   * bị giữ nguyên) và kết thúc mọi phiên phần mềm đang mở với `ACCOUNT_DELETED` (phần mềm phải đăng
   * nhập lại; máy cũ không chiếm thêm suất). Username trùng khách chưa xóa: 409 `USERNAME_TAKEN`.
   */
  private async restoreCustomer(id: string, user: AdminMe): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockTrashedCustomer(tx, user, id);
        // Username duy nhất trên toàn bộ khách chưa xóa (không theo phạm vi); chỉ trả 409.
        const taken = await tx.customer.findFirst({
          where: { username: row.username, deletedAt: null },
          select: { id: true },
        });
        if (taken) {
          throw usernameTaken();
        }
        await tx.customer.update({
          where: { id },
          data: { deletedAt: null },
          select: { id: true },
        });
        const { count } = await tx.clientSession.updateMany({
          where: { endedAt: null, customer: this.scope.customerWhere(user, { id }) },
          data: { endedAt: this.clock.now(), endReason: SessionEndReason.ACCOUNT_DELETED },
        });
        await this.audit.log(
          {
            action: AuditAction.CUSTOMER_RESTORE,
            entityType: AuditEntityType.CUSTOMER,
            entityId: id,
            customerId: id,
            before: { deletedAt: row.deletedAt },
            after: { deletedAt: null, endedSessions: count },
          },
          tx,
        );
      });
    } catch (err) {
      // Khôi phục cùng lúc với tạo / sửa khách cùng username: index unique một phần chặn (P2002).
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
  }

  /**
   * Xóa vĩnh viễn khách cùng đơn, thông báo web (về khách hoặc về đơn của khách), phiên, thiết bị,
   * sự kiện đăng nhập, số liệu sử dụng trong một transaction; giữ `AuditLog`, `TrialDeviceUsage`.
   * Ảnh biên lai của các đơn xóa khỏi `FileStorage` sau khi commit (lỗi chỉ ghi log cảnh báo).
   */
  private async purgeCustomer(id: string, user: AdminMe): Promise<void> {
    const receiptKeys = await this.prisma.$transaction(async (tx) => {
      const row = await this.lockTrashedCustomer(tx, user, id);
      const inScope = this.scope.customerWhere(user, { id }, { includeDeleted: true });
      const orders = await tx.order.findMany({
        where: this.scope.orderWhere(user, { customerId: id }, { includeDeleted: true }),
        select: { id: true, receiptImageKey: true },
      });
      const orderIds = orders.map((order) => order.id);
      const deleted: DeletedCounts = {};
      deleted.notifications = (
        await tx.notification.deleteMany({
          where: {
            OR: [
              { customer: inScope },
              ...(orderIds.length === 0 ? [] : [{ orderId: { in: orderIds } }]),
            ],
          },
        })
      ).count;
      deleted.clientSessions = (
        await tx.clientSession.deleteMany({ where: { customer: inScope } })
      ).count;
      deleted.devices = (await tx.device.deleteMany({ where: { customer: inScope } })).count;
      deleted.orders = (
        await tx.order.deleteMany({
          where: this.scope.orderWhere(user, { customerId: id }, { includeDeleted: true }),
        })
      ).count;
      // `LoginEvent`, `UsageDaily` chỉ có cột `customerId` (không có quan hệ): khách đã được kiểm
      // phạm vi và khóa dòng ở trên.
      deleted.loginEvents = (await tx.loginEvent.deleteMany({ where: { customerId: id } })).count;
      deleted.usageDaily = (await tx.usageDaily.deleteMany({ where: { customerId: id } })).count;
      await tx.customer.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_PURGE,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: { code: row.code, fullName: row.fullName, username: row.username, deleted },
        },
        tx,
      );
      return orders.flatMap((order) =>
        order.receiptImageKey === null ? [] : [order.receiptImageKey],
      );
    });
    await this.deleteFiles(receiptKeys);
  }

  /** Xóa file sau commit: lỗi không hoàn tác DB, chỉ ghi log cảnh báo (không ghi khóa file đầy đủ). */
  private async deleteFiles(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.files.delete(key);
      } catch (err) {
        this.logger.warn(
          `Không xóa được ảnh biên lai của khách đã xóa vĩnh viễn: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Nhân viên

  /** Tài khoản admin đã xóa mềm (mọi vai trò), sau `lockUserTokens`. Không có hoặc chưa xóa: 404. */
  private async findTrashedUser(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.adminUser.findFirst({
      where: { id, ...IN_TRASH },
      select: { id: true, username: true, fullName: true, role: true, deletedAt: true },
    });
    if (!row) {
      throw notFound();
    }
    return row;
  }

  /**
   * Khôi phục nhân viên: chỉ `deletedAt` về null (mật khẩu, kích hoạt, tỉ lệ hoa hồng giữ nguyên;
   * refresh token đã bị thu hồi khi xóa nên không dùng lại được). Username trùng tài khoản admin chưa
   * xóa: 409 `USERNAME_TAKEN`. Xóa cache của guard sau commit.
   */
  private async restoreStaff(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockUserTokens(tx, id);
        const row = await this.findTrashedUser(tx, id);
        const taken = await tx.adminUser.findFirst({
          where: { username: row.username, deletedAt: null },
          select: { id: true },
        });
        if (taken) {
          throw usernameTaken();
        }
        await tx.adminUser.update({
          where: { id },
          data: { deletedAt: null },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: AuditAction.STAFF_RESTORE,
            entityType: AuditEntityType.ADMIN_USER,
            entityId: id,
            before: { deletedAt: row.deletedAt },
            after: { deletedAt: null },
          },
          tx,
        );
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
    this.users.invalidate(id);
  }

  /**
   * Xóa vĩnh viễn nhân viên (Notes, phương án a): còn là người tạo / người phụ trách của khách (kể
   * cả khách trong thùng rác), người tạo / xác nhận / được tính doanh số của đơn, hoặc người tạo
   * thông báo app (kể cả đã xóa) thì 409 `STAFF_IN_USE` kèm `details.references`. Ngược lại: bỏ
   * `createdById` của tài khoản admin khác, xóa refresh token, link đặt lại mật khẩu, thông báo web
   * của nhân viên rồi xóa tài khoản. Nhật ký cũ giữ nguyên (trang Nhật ký hiện "Tài khoản đã xóa").
   */
  private async purgeStaff(id: string, user: AdminMe): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, id);
      const row = await this.findTrashedUser(tx, id);
      // Truy vấn tuần tự: một transaction tương tác chỉ có một kết nối.
      const customers = await tx.customer.count({
        where: this.scope.customerWhere(
          user,
          { OR: [{ createdById: id }, { ownerId: id }] },
          { includeDeleted: true },
        ),
      });
      const orders = await tx.order.count({
        where: this.scope.orderWhere(
          user,
          { OR: [{ createdById: id }, { confirmedById: id }, { creditedToId: id }] },
          { includeDeleted: true },
        ),
      });
      const announcements = await tx.announcement.count({
        where: this.scope.announcementWhere(user, { createdById: id }, { includeDeleted: true }),
      });
      const references: StaffReference[] = [
        ...(customers > 0 ? [StaffReference.CUSTOMER] : []),
        ...(orders > 0 ? [StaffReference.ORDER] : []),
        ...(announcements > 0 ? [StaffReference.ANNOUNCEMENT] : []),
      ];
      if (references.length > 0) {
        const details: StaffInUseDetails = { references };
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.STAFF_IN_USE, { ...details });
      }
      const deleted: DeletedCounts = {};
      const { count: clearedCreatedBy } = await tx.adminUser.updateMany({
        where: { createdById: id },
        data: { createdById: null },
      });
      deleted.refreshTokens = (
        await tx.refreshToken.deleteMany({ where: { adminUserId: id } })
      ).count;
      deleted.passwordResetTokens = (
        await tx.passwordResetToken.deleteMany({ where: { adminUserId: id } })
      ).count;
      deleted.notifications = (
        await tx.notification.deleteMany({ where: { recipientId: id } })
      ).count;
      await tx.adminUser.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.STAFF_PURGE,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: id,
          before: {
            username: row.username,
            fullName: row.fullName,
            role: row.role,
            clearedCreatedBy,
            deleted,
          },
        },
        tx,
      );
    });
    this.users.invalidate(id);
  }

  // ---------------------------------------------------------------------------------------------
  // Gói

  /** Gói đã xóa mềm, sau `lockPlans`. Không có hoặc chưa xóa: 404. */
  private async findTrashedPlan(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.plan.findFirst({ where: { id, ...IN_TRASH }, select: PLAN_SELECT });
    if (!row) {
      throw notFound();
    }
    return row;
  }

  /**
   * Khôi phục gói về cuối thứ tự (`sortOrder` = max gói chưa xóa + 1, hoặc 0), giữ `isActive` và cờ
   * mặc định khi gia hạn; nếu một gói khác đang giữ cờ (phòng thủ: đặt cờ đã bỏ cờ của gói đã xóa)
   * thì gói khôi phục bỏ cờ, để tối đa một gói mặc định.
   */
  private async restorePlan(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const row = await this.findTrashedPlan(tx, id);
      const { _max } = await tx.plan.aggregate({
        where: { deletedAt: null },
        _max: { sortOrder: true },
      });
      const sortOrder = _max.sortOrder === null ? 0 : _max.sortOrder + 1;
      let isDefaultRenewal = row.isDefaultRenewal;
      if (isDefaultRenewal) {
        const other = await tx.plan.findFirst({
          where: { isDefaultRenewal: true, id: { not: id } },
          select: { id: true },
        });
        isDefaultRenewal = other === null;
      }
      await tx.plan.update({
        where: { id },
        data: { deletedAt: null, sortOrder, isDefaultRenewal },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: AuditAction.PLAN_RESTORE,
          entityType: AuditEntityType.PLAN,
          entityId: id,
          before: {
            deletedAt: row.deletedAt,
            sortOrder: row.sortOrder,
            isDefaultRenewal: row.isDefaultRenewal,
          },
          after: { deletedAt: null, sortOrder, isDefaultRenewal },
        },
        tx,
      );
    });
  }

  /**
   * Xóa vĩnh viễn gói chưa có đơn và không là gói hiện tại của khách nào (kể cả khách, đơn của khách
   * trong thùng rác); ngược lại 409 `PLAN_HAS_ORDERS`. `DiscountCode.planIds` giữ nguyên id gói.
   */
  private async purgePlan(id: string, user: AdminMe): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const row = await this.findTrashedPlan(tx, id);
      const orders = await tx.order.count({
        where: this.scope.orderWhere(user, { planId: id }, { includeDeleted: true }),
      });
      const customers = await tx.customer.count({
        where: this.scope.customerWhere(user, { currentPlanId: id }, { includeDeleted: true }),
      });
      if (orders > 0 || customers > 0) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.PLAN_HAS_ORDERS);
      }
      await tx.plan.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.PLAN_PURGE,
          entityType: AuditEntityType.PLAN,
          entityId: id,
          before: {
            name: row.name,
            durationValue: row.durationValue,
            durationUnit: row.durationUnit,
            price: row.price,
          },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Mã giảm giá

  /** Khóa dòng mã đã xóa mềm (`SELECT … FOR UPDATE`) rồi đọc. Không có hoặc chưa xóa: 404. */
  private async lockTrashedDiscountCode(tx: Prisma.TransactionClient, id: string) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "DiscountCode" WHERE "id" = ${id}::uuid AND "deletedAt" IS NOT NULL FOR UPDATE`;
    if (locked.length === 0) {
      throw notFound();
    }
    return tx.discountCode.findUniqueOrThrow({ where: { id }, select: DISCOUNT_SELECT });
  }

  /**
   * Khôi phục mã giảm giá (giữ `usedCount`, `isActive`, gói áp dụng). Mã trùng mã chưa xóa: 409
   * `DISCOUNT_CODE_TAKEN`.
   */
  private async restoreDiscountCode(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockTrashedDiscountCode(tx, id);
        const taken = await tx.discountCode.findFirst({
          where: { code: row.code, deletedAt: null },
          select: { id: true },
        });
        if (taken) {
          throw codeTaken();
        }
        await tx.discountCode.update({
          where: { id },
          data: { deletedAt: null },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: AuditAction.DISCOUNT_CODE_RESTORE,
            entityType: AuditEntityType.DISCOUNT_CODE,
            entityId: id,
            before: { deletedAt: row.deletedAt },
            after: { deletedAt: null },
          },
          tx,
        );
      });
    } catch (err) {
      // Khôi phục cùng lúc với tạo mã cùng tên: index unique một phần chặn (P2002).
      if (isUniqueViolation(err)) {
        throw codeTaken();
      }
      throw err;
    }
  }

  /** Xóa vĩnh viễn mã chưa có đơn (kể cả đơn của khách trong thùng rác); có thì 409. */
  private async purgeDiscountCode(id: string, user: AdminMe): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockTrashedDiscountCode(tx, id);
      const orders = await tx.order.count({
        where: this.scope.orderWhere(user, { discountCodeId: id }, { includeDeleted: true }),
      });
      if (orders > 0) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.DISCOUNT_CODE_HAS_ORDERS);
      }
      await tx.discountCode.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.DISCOUNT_CODE_PURGE,
          entityType: AuditEntityType.DISCOUNT_CODE,
          entityId: id,
          before: { code: row.code, type: row.type, value: row.value, usedCount: row.usedCount },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Thông báo app

  /**
   * Khóa dòng thông báo (`SELECT … FOR UPDATE`) rồi đọc lại theo phạm vi, kể cả đã xóa mềm, chỉ khi
   * đang ở thùng rác. Không có, chưa xóa, ngoài phạm vi: 404.
   */
  private async lockTrashedAnnouncement(tx: Prisma.TransactionClient, user: AdminMe, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "Announcement" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const row = await tx.announcement.findFirst({
      where: this.scope.announcementWhere(user, { id, ...IN_TRASH }, { includeDeleted: true }),
      select: ANNOUNCEMENT_SELECT,
    });
    if (!row) {
      throw notFound();
    }
    return row;
  }

  /** Khôi phục thông báo app: lại có trong envelope của khách thuộc đối tượng khi đang hiệu lực. */
  private async restoreAnnouncement(id: string, user: AdminMe): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockTrashedAnnouncement(tx, user, id);
      await tx.announcement.update({
        where: { id },
        data: { deletedAt: null },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: AuditAction.ANNOUNCEMENT_RESTORE,
          entityType: AuditEntityType.ANNOUNCEMENT,
          entityId: id,
          before: { deletedAt: row.deletedAt },
          after: { deletedAt: null },
        },
        tx,
      );
    });
  }

  private async purgeAnnouncement(id: string, user: AdminMe): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockTrashedAnnouncement(tx, user, id);
      await tx.announcement.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.ANNOUNCEMENT_PURGE,
          entityType: AuditEntityType.ANNOUNCEMENT,
          entityId: id,
          before: { title: row.title, target: row.target, planId: row.planId },
        },
        tx,
      );
    });
  }
}

/** Một trang của `kind`: tổng, id của trang theo thứ tự, rồi chi tiết theo đúng thứ tự đó. */
async function pageOf<Item extends TrashItem>(
  kind: TrashKind<Item>,
  query: TrashListQuery,
): Promise<Paginated<Item>> {
  const [total, ids] = await Promise.all([
    kind.count(),
    kind.ids((query.page - 1) * query.pageSize, query.pageSize),
  ]);
  const rows = ids.length === 0 ? [] : await kind.load(ids);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items = ids.flatMap((id) => {
    const row = byId.get(id);
    return row === undefined ? [] : [row];
  });
  return { items, total, page: query.page, pageSize: query.pageSize };
}
