import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  EXPORT_MAX_ROWS,
  ErrorCode,
  type Paginated,
  type StaffCreate,
  type StaffHasCustomersDetails,
  type StaffItem,
  type StaffListQuery,
  type StaffTempPassword,
  type StaffUpdate,
  formatPercent,
} from '@license-system/shared';
import type { Response } from 'express';
import { AuditService } from '../../common/audit/audit.service';
import { AdminUserCache } from '../../common/auth/admin-user.cache';
import { generateTempPassword, hashPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { vnMonthRange } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import { AdminRole, OrderStatus, type Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { invalidateResetTokensIn } from '../admin-auth/password-reset.service';
import { RefreshTokensService, lockUserTokens } from '../admin-auth/refresh-tokens.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';

const STAFF_SELECT = {
  id: true,
  username: true,
  fullName: true,
  phone: true,
  zalo: true,
  email: true,
  commissionRate: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
} as const satisfies Prisma.AdminUserSelect;

type StaffRow = Prisma.AdminUserGetPayload<{ select: typeof STAFF_SELECT }>;

/** Trường sửa được qua PATCH, ở dạng so sánh được (`commissionRate` là số). */
type EditableFields = Required<StaffUpdate>;
type EditableKey = keyof EditableFields;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'fullName',
  'phone',
  'zalo',
  'email',
  'commissionRate',
  'isActive',
];

interface StaffStats {
  customerCount: number;
  monthOrderCount: number;
  monthRevenue: number;
}

const NO_STATS: StaffStats = { customerCount: 0, monthOrderCount: 0, monthRevenue: 0 };

/**
 * id của URL ở dạng chữ thường như id trong DB và trong token: khóa `lockUserTokens`, khóa cache
 * của `JwtAdminGuard` và `entityId` của nhật ký phải khớp với id đó. Không phải UUID thì 404
 * trước khi chạm DB.
 */
function parseStaffId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

/** Đối tượng của `/staff`: tài khoản STAFF chưa xóa mềm. */
function staffWhere(id: string): Prisma.AdminUserWhereInput {
  return { id, role: AdminRole.STAFF, deletedAt: null };
}

/** Nhân viên của `GET /staff`: STAFF chưa xóa mềm. */
const LIST_WHERE: Prisma.AdminUserWhereInput = { role: AdminRole.STAFF, deletedAt: null };

/** Mới tạo trước; cùng thời điểm thì `id` giảm dần. */
const LIST_ORDER_BY: Prisma.AdminUserOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** Cột của file `nhan-vien`: cột của bảng trang Nhân viên, trừ Thao tác. */
const EXPORT_COLUMNS: readonly ExportColumn<StaffItem>[] = [
  { header: 'Họ tên', width: 28, value: (item) => item.fullName },
  { header: 'Tên đăng nhập', width: 20, value: (item) => item.username },
  { header: 'SĐT', width: 16, value: (item) => item.phone },
  { header: 'Kích hoạt', width: 12, value: (item) => (item.isActive ? 'Bật' : 'Tắt') },
  { header: 'Tỉ lệ HH', width: 10, value: (item) => formatPercent(item.commissionRate) },
  { header: 'Số khách', width: 10, type: 'int', value: (item) => item.customerCount },
  { header: 'Số đơn tháng', width: 14, type: 'int', value: (item) => item.monthOrderCount },
  { header: 'Doanh thu tháng', width: 16, type: 'money', value: (item) => item.monthRevenue },
];

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function usernameTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.USERNAME_TAKEN);
}

function editableFields(row: StaffRow): EditableFields {
  return {
    fullName: row.fullName,
    phone: row.phone,
    zalo: row.zalo,
    email: row.email,
    commissionRate: Number(row.commissionRate),
    isActive: row.isActive,
  };
}

function toItem(row: StaffRow, stats: StaffStats): StaffItem {
  return {
    id: row.id,
    username: row.username,
    ...editableFields(row),
    createdAt: row.createdAt.toISOString(),
    ...stats,
  };
}

/** Các trường của `input` khác giá trị hiện tại (trường không gửi thì bỏ qua). */
function changedFields(current: EditableFields, input: StaffUpdate): Partial<EditableFields> {
  const changes: Partial<Record<EditableKey, unknown>> = {};
  for (const key of EDITABLE_KEYS) {
    const value = input[key];
    if (value !== undefined && value !== current[key]) {
      changes[key] = value;
    }
  }
  return changes as Partial<EditableFields>;
}

function pick(source: EditableFields, keys: readonly EditableKey[]): Partial<EditableFields> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Partial<EditableFields>;
}

/**
 * Quản lý nhân viên (FR-10 đến FR-12, FR-14). Chỉ thao tác trên tài khoản STAFF chưa xóa; còn lại
 * 404. Tắt, xóa, reset mật khẩu thu hồi mọi refresh token trong cùng transaction (đã giữ
 * `lockUserTokens`), rồi xóa cache của `JwtAdminGuard` sau commit để access token cũ bị chặn ngay.
 * Tắt và xóa còn ngắt ngay mọi socket thông báo của nhân viên (FR-06, Story 5.2); reset mật khẩu
 * không ngắt.
 * Đếm khách theo điều kiện của `CustomerScopeService` với người gọi (`user`, luôn là ADMIN vì
 * controller chỉ cho ADMIN).
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly refreshTokens: RefreshTokensService,
    private readonly users: AdminUserCache,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notificationsGateway: NotificationsGateway,
    private readonly exports: ExportService,
  ) {}

  /** Trang nhân viên, mới tạo trước, kèm số liệu (chỉ tính cho các nhân viên của trang). */
  async list(query: StaffListQuery, user: AdminMe): Promise<Paginated<StaffItem>> {
    const where = LIST_WHERE;
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.adminUser.count({ where }),
      this.prisma.adminUser.findMany({
        where,
        orderBy: LIST_ORDER_BY,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: STAFF_SELECT,
      }),
    ]);
    const ids = rows.map((row) => row.id);
    const stats = await this.stats(ids, user);
    return {
      items: rows.map((row) => toItem(row, stats.get(row.id) ?? NO_STATS)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * `GET /staff?format=xlsx` (Story 6.1): file `nhan-vien` của mọi nhân viên của danh sách, cùng thứ
   * tự, cùng số liệu (`stats`, tính theo lô). Chụp danh sách id trước (tối đa `EXPORT_MAX_ROWS` + 1:
   * vượt thì 413 trước khi gửi byte nào).
   */
  async export(user: AdminMe, res: Response): Promise<void> {
    const snapshot = await this.prisma.adminUser.findMany({
      where: LIST_WHERE,
      orderBy: LIST_ORDER_BY,
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    await this.exports.stream(res, {
      fileName: 'nhan-vien',
      sheetName: 'Nhân viên',
      columns: EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id),
        async (chunk) => {
          const rows = await this.prisma.adminUser.findMany({
            where: { AND: [LIST_WHERE, { id: { in: chunk } }] },
            select: STAFF_SELECT,
          });
          const stats = await this.stats(
            rows.map((row) => row.id),
            user,
          );
          return rows.map((row) => toItem(row, stats.get(row.id) ?? NO_STATS));
        },
        (item) => item.id,
      ),
    });
  }

  async get(rawId: string, user: AdminMe): Promise<StaffItem> {
    return this.withStats(await this.findStaff(parseStaffId(rawId)), user);
  }

  /** Tạo nhân viên với mật khẩu tạm do Admin nhập: lần đăng nhập đầu phải đổi mật khẩu. */
  async create(input: StaffCreate, actorId: string): Promise<StaffItem> {
    const taken = await this.prisma.adminUser.findFirst({
      where: { username: input.username, deletedAt: null },
      select: { id: true },
    });
    if (taken) {
      throw usernameTaken();
    }

    const passwordHash = await hashPassword(input.password);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.adminUser.create({
          data: {
            username: input.username,
            passwordHash,
            fullName: input.fullName,
            phone: input.phone,
            zalo: input.zalo,
            email: input.email,
            role: AdminRole.STAFF,
            isActive: input.isActive,
            commissionRate: input.commissionRate,
            mustChangePassword: true,
            createdById: actorId,
          },
          select: STAFF_SELECT,
        });
        await this.audit.log(
          {
            action: AuditAction.STAFF_CREATE,
            entityType: AuditEntityType.ADMIN_USER,
            entityId: created.id,
            after: {
              id: created.id,
              username: created.username,
              ...editableFields(created),
              createdAt: created.createdAt,
              mustChangePassword: true,
            },
          },
          tx,
        );
        return created;
      });
      return toItem(row, NO_STATS);
    } catch (err) {
      // Hai Admin tạo cùng username một lúc: index unique một phần chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
  }

  /**
   * Sửa các trường gửi lên. Không có gì đổi thì không ghi DB, không ghi nhật ký. Chỉ đổi
   * `isActive` thì ghi `STAFF_ACTIVATE` / `STAFF_DEACTIVATE`; tắt thì thu hồi mọi refresh token và
   * ngắt socket sau commit. Tắt hoặc đổi email thì vô hiệu mọi link đặt lại mật khẩu chưa dùng
   * (Story 7.2): link cũ gửi tới email cũ không còn đặt lại được. Hai trường hợp này khóa theo user
   * (`lockUserTokens`) trước khi ghi, để xếp hàng với lượt đặt lại bằng link.
   */
  async update(rawId: string, input: StaffUpdate, user: AdminMe): Promise<StaffItem> {
    const id = parseStaffId(rawId);
    const current = await this.findStaff(id);
    const before = editableFields(current);
    const changes = changedFields(before, input);
    const keys = Object.keys(changes) as EditableKey[];
    if (keys.length === 0) {
      return this.withStats(current, user);
    }

    const deactivating = changes.isActive === false;
    const invalidatingResetLinks = deactivating || changes.email !== undefined;
    let action: AuditAction = AuditAction.STAFF_UPDATE;
    if (keys.length === 1 && changes.isActive !== undefined) {
      action = changes.isActive ? AuditAction.STAFF_ACTIVATE : AuditAction.STAFF_DEACTIVATE;
    }

    const row = await this.prisma.$transaction(async (tx) => {
      if (invalidatingResetLinks) {
        await lockUserTokens(tx, id);
      }
      const { count } = await tx.adminUser.updateMany({ where: staffWhere(id), data: changes });
      if (count === 0) {
        throw notFound();
      }
      if (deactivating) {
        await this.refreshTokens.revokeUserTokensIn(tx, id);
      }
      if (invalidatingResetLinks) {
        await invalidateResetTokensIn(tx, id, this.clock.now());
      }
      await this.audit.log(
        {
          action,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: id,
          before: pick(before, keys),
          after: changes,
        },
        tx,
      );
      return tx.adminUser.findUniqueOrThrow({ where: { id }, select: STAFF_SELECT });
    });

    this.users.invalidate(id);
    if (deactivating) {
      this.notificationsGateway.disconnectUser(id);
    }
    return this.withStats(row, user);
  }

  /**
   * Đặt mật khẩu tạm mới (sinh ngẫu nhiên), bật `mustChangePassword`, thu hồi mọi refresh token,
   * vô hiệu mọi link đặt lại chưa dùng (Story 7.2). Mật khẩu tạm chỉ trả ở đây, một lần; không ghi
   * vào nhật ký hay log.
   */
  async resetPassword(rawId: string): Promise<StaffTempPassword> {
    const id = parseStaffId(rawId);
    const current = await this.findStaff(id);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, id);
      const { count } = await tx.adminUser.updateMany({
        where: staffWhere(id),
        data: { passwordHash, mustChangePassword: true },
      });
      if (count === 0) {
        throw notFound();
      }
      await this.refreshTokens.revokeUserTokensIn(tx, id);
      await invalidateResetTokensIn(tx, id, this.clock.now());
      await this.audit.log(
        {
          action: AuditAction.STAFF_PASSWORD_RESET,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: id,
          before: { mustChangePassword: current.mustChangePassword },
          after: { mustChangePassword: true },
        },
        tx,
      );
    });

    this.users.invalidate(id);
    return { tempPassword };
  }

  /**
   * Xóa mềm, thu hồi mọi refresh token, vô hiệu mọi link đặt lại chưa dùng (Story 7.2). Còn khách
   * chưa xóa phụ trách thì 409 `STAFF_HAS_CUSTOMERS` kèm số khách (chuyển khách
   * ở Story 2.11). Khách mới gán cho nhân viên đúng lúc xóa không bị khóa này chặn (chấp nhận).
   */
  async remove(rawId: string, user: AdminMe): Promise<void> {
    const id = parseStaffId(rawId);
    await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, id);
      const staff = await tx.adminUser.findFirst({ where: staffWhere(id), select: { id: true } });
      if (!staff) {
        throw notFound();
      }
      const customerCount = await tx.customer.count({
        where: this.scope.customerWhere(user, { ownerId: id }),
      });
      if (customerCount > 0) {
        const details: StaffHasCustomersDetails = { customerCount };
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.STAFF_HAS_CUSTOMERS, { ...details });
      }
      const deletedAt = this.clock.now();
      const { count } = await tx.adminUser.updateMany({
        where: staffWhere(id),
        data: { deletedAt },
      });
      if (count === 0) {
        throw notFound();
      }
      await this.refreshTokens.revokeUserTokensIn(tx, id);
      await invalidateResetTokensIn(tx, id, deletedAt);
      await this.audit.log(
        {
          action: AuditAction.STAFF_DELETE,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: id,
          before: { deletedAt: null },
          after: { deletedAt },
        },
        tx,
      );
    });

    this.users.invalidate(id);
    this.notificationsGateway.disconnectUser(id);
  }

  /** `id` đã qua `parseStaffId`. */
  private async findStaff(id: string): Promise<StaffRow> {
    const row = await this.prisma.adminUser.findFirst({
      where: staffWhere(id),
      select: STAFF_SELECT,
    });
    if (!row) {
      throw notFound();
    }
    return row;
  }

  private async withStats(row: StaffRow, user: AdminMe): Promise<StaffItem> {
    const stats = await this.stats([row.id], user);
    return toItem(row, stats.get(row.id) ?? NO_STATS);
  }

  /**
   * Số khách đang phụ trách (khách trong phạm vi của `user`, tức chưa xóa, theo `ownerId`), số đơn
   * hoàn tất và doanh thu trong tháng hiện tại theo giờ VN, tính cho người được tính doanh số
   * (`creditedToId`, PRD mục 5.10). Đếm đơn chỉ trả số tổng hợp nên lọc theo `creditedToId`, không
   * qua điều kiện khách (ngoại lệ AGENTS.md quy tắc 1).
   */
  private async stats(ids: string[], user: AdminMe): Promise<Map<string, StaffStats>> {
    const result = new Map<string, StaffStats>();
    if (ids.length === 0) {
      return result;
    }
    const paidAt = vnMonthRange(this.clock.now());
    const [orders, customers] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['creditedToId'],
        where: { status: OrderStatus.COMPLETED, creditedToId: { in: ids }, paidAt },
        _count: { _all: true },
        _sum: { amountReceived: true },
      }),
      this.prisma.customer.groupBy({
        by: ['ownerId'],
        where: this.scope.customerWhere(user, { ownerId: { in: ids } }),
        _count: { _all: true },
      }),
    ]);
    const entry = (id: string): StaffStats => {
      let found = result.get(id);
      if (!found) {
        found = { ...NO_STATS };
        result.set(id, found);
      }
      return found;
    };
    for (const row of orders) {
      if (row.creditedToId === null) continue;
      const found = entry(row.creditedToId);
      found.monthOrderCount = row._count._all;
      found.monthRevenue = row._sum.amountReceived ?? 0;
    }
    for (const row of customers) {
      entry(row.ownerId).customerCount = row._count._all;
    }
    return result;
  }
}
