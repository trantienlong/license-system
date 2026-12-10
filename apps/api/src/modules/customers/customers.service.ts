import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AdminRole,
  AuditAction,
  AuditEntityType,
  type CustomerCounts,
  type CustomerCreate,
  type CustomerList,
  type CustomerListItem,
  type CustomerListQuery,
  type CustomerSort,
  CustomerStatusFilter,
  ErrorCode,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { hashPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { daysLeft, startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { customerStatus, customerStatusWhere } from './customer-status';

const PERSON_SELECT = { select: { id: true, fullName: true } } as const;

/** Cột của một dòng danh sách. Người tạo, người phụ trách chỉ chọn khi người gọi là ADMIN. */
const ROW_SELECT = {
  id: true,
  code: true,
  username: true,
  fullName: true,
  phone: true,
  email: true,
  expiresAt: true,
  isTrial: true,
  locked: true,
  deletedAt: true,
  maxDevices: true,
  lastLoginAt: true,
  createdAt: true,
  plan: { select: { id: true, name: true } },
  // Máy đang dùng = máy chưa thu hồi.
  _count: { select: { devices: { where: { revokedAt: null } } } },
} as const satisfies Prisma.CustomerSelect;

const ADMIN_ROW_SELECT = {
  ...ROW_SELECT,
  createdBy: PERSON_SELECT,
  owner: PERSON_SELECT,
} as const satisfies Prisma.CustomerSelect;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof ROW_SELECT }> &
  Partial<
    Pick<Prisma.CustomerGetPayload<{ select: typeof ADMIN_ROW_SELECT }>, 'createdBy' | 'owner'>
  >;

/** Cột tìm theo `q` (chứa chuỗi, không phân biệt hoa thường). */
const SEARCH_FIELDS = ['code', 'fullName', 'username', 'phone'] as const;

/** Cột có thể null: luôn xếp cuối dù tăng hay giảm. */
const NULLABLE_SORT_FIELDS: ReadonlySet<string> = new Set(['expiresAt', 'lastLoginAt']);

const STATUS_FILTERS = Object.values(CustomerStatusFilter);

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

function usernameTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.USERNAME_TAKEN);
}

/**
 * Mã khách `KH` + số của `customer_code_seq`, đủ 6 chữ số. Không dùng `lpad` của SQL: `lpad` cắt số
 * từ 1.000.000 trở lên.
 */
export function customerCode(n: bigint): string {
  return `KH${n.toString().padStart(6, '0')}`;
}

/** Thoát `\`, `%`, `_` để `contains` khớp đúng ký tự đó, không coi là ký tự đại diện của LIKE. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function orderBy(sort: CustomerSort): Prisma.CustomerOrderByWithRelationInput[] {
  const [field, dir] = sort.split(':') as [string, Prisma.SortOrder];
  const primary = NULLABLE_SORT_FIELDS.has(field)
    ? { [field]: { sort: dir, nulls: 'last' } }
    : { [field]: dir };
  return [primary, { id: dir }];
}

/** Điều kiện của các bộ lọc (ngoài phạm vi). `ownerId` chỉ áp khi người gọi là ADMIN. */
function filterWhere(
  query: CustomerListQuery,
  isAdmin: boolean,
  now: Date,
  warnDays: number,
): Prisma.CustomerWhereInput {
  const filters: Prisma.CustomerWhereInput[] = [];
  if (query.q) {
    const contains = escapeLike(query.q);
    filters.push({
      OR: SEARCH_FIELDS.map((field) => ({ [field]: { contains, mode: 'insensitive' } })),
    });
  }
  if (query.status) {
    filters.push(customerStatusWhere(query.status, now, warnDays));
  }
  if (query.planId) {
    filters.push({ currentPlanId: query.planId });
  }
  if (isAdmin && query.ownerId) {
    filters.push({ ownerId: query.ownerId });
  }
  if (query.expiresFrom || query.expiresTo) {
    // Ngày VN, tính cả hai đầu: [00:00 VN ngày from, 00:00 VN ngày sau to).
    filters.push({
      expiresAt: {
        ...(query.expiresFrom && { gte: startOfVnDate(query.expiresFrom) }),
        ...(query.expiresTo && { lt: vnStartOfDayAfter(startOfVnDate(query.expiresTo), 1) }),
      },
    });
  }
  return { AND: filters };
}

function toItem(row: CustomerRow, now: Date, warnDays: number): CustomerListItem {
  const item: CustomerListItem = {
    id: row.id,
    code: row.code,
    username: row.username,
    fullName: row.fullName,
    phone: row.phone,
    email: row.email,
    plan: row.plan ? { id: row.plan.id, name: row.plan.name } : null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    daysLeft: row.expiresAt ? daysLeft(row.expiresAt, now) : null,
    status: customerStatus(row, now, warnDays),
    isTrial: row.isTrial,
    maxDevices: row.maxDevices,
    activeDevices: row._count.devices,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
  // STAFF không nhận khóa `createdBy`, `owner` (PRD mục 3), không phải giá trị null.
  if (row.createdBy && row.owner) {
    item.createdBy = { id: row.createdBy.id, fullName: row.createdBy.fullName };
    item.owner = { id: row.owner.id, fullName: row.owner.fullName };
  }
  return item;
}

/**
 * Khách hàng (FR-20, FR-22, FR-23). Mọi truy vấn khách đi qua `CustomerScopeService.customerWhere`
 * (STAFF chỉ thấy khách mình phụ trách); bộ lọc truyền qua tham số `extra`. Trạng thái và số ngày
 * còn lại tính bằng `customerStatus()` / `daysLeft()`; lọc và đếm theo trạng thái bằng điều kiện SQL
 * tương đương (`customerStatusWhere`).
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Trang khách khớp bộ lọc kèm số đếm từng thẻ lọc nhanh. Số đếm chỉ theo phạm vi, không áp bộ lọc
   * nào khác. Cùng một transaction để trang, tổng và số đếm nhất quán.
   */
  async list(query: CustomerListQuery, user: AdminMe): Promise<CustomerList> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const isAdmin = user.role === AdminRole.ADMIN;
    const where = this.scope.customerWhere(user, filterWhere(query, isAdmin, now, warnDays));
    const [total, rows, all, ...byStatus] = await this.prisma.$transaction([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: orderBy(query.sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: isAdmin ? ADMIN_ROW_SELECT : ROW_SELECT,
      }),
      this.prisma.customer.count({ where: this.scope.customerWhere(user) }),
      ...STATUS_FILTERS.map((filter) =>
        this.prisma.customer.count({
          where: this.scope.customerWhere(user, customerStatusWhere(filter, now, warnDays)),
        }),
      ),
    ]);
    const counts = { ALL: all } as CustomerCounts;
    STATUS_FILTERS.forEach((filter, index) => {
      counts[filter] = byStatus[index] ?? 0;
    });
    return {
      items: rows.map((row) => toItem(row, now, warnDays)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts,
    };
  }

  /**
   * Tạo khách chưa kích hoạt (chờ thanh toán): người gọi là người tạo và người phụ trách. Lấy mã,
   * ghi khách và nhật ký `CUSTOMER_CREATE` trong một transaction (số của sequence bị bỏ khi
   * transaction lỗi là chấp nhận được). Username trùng khách chưa xóa thì 409 `USERNAME_TAKEN`.
   */
  async create(input: CustomerCreate, user: AdminMe): Promise<CustomerListItem> {
    // Username duy nhất trên toàn bộ khách chưa xóa (không theo phạm vi); chỉ trả 409, không lộ khách.
    const taken = await this.prisma.customer.findFirst({
      where: { username: input.username, deletedAt: null },
      select: { id: true },
    });
    if (taken) {
      throw usernameTaken();
    }

    const [passwordHash, license] = await Promise.all([
      hashPassword(input.password),
      this.settings.get('license'),
    ]);
    const isAdmin = user.role === AdminRole.ADMIN;
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const [next] = await tx.$queryRaw<
          { n: bigint }[]
        >`SELECT nextval('customer_code_seq') AS n`;
        const created = await tx.customer.create({
          data: {
            code: customerCode(next!.n),
            username: input.username,
            passwordHash,
            fullName: input.fullName,
            phone: input.phone,
            email: input.email,
            note: input.note,
            maxDevices: input.maxDevices ?? license.defaultMaxDevices,
            createdById: user.id,
            ownerId: user.id,
          },
          select: { ...(isAdmin ? ADMIN_ROW_SELECT : ROW_SELECT), note: true, currentPlanId: true },
        });
        await this.audit.log(
          {
            action: AuditAction.CUSTOMER_CREATE,
            entityType: AuditEntityType.CUSTOMER,
            entityId: created.id,
            customerId: created.id,
            after: {
              id: created.id,
              code: created.code,
              username: created.username,
              fullName: created.fullName,
              phone: created.phone,
              email: created.email,
              note: created.note,
              maxDevices: created.maxDevices,
              expiresAt: created.expiresAt,
              isTrial: created.isTrial,
              currentPlanId: created.currentPlanId,
              createdById: user.id,
              ownerId: user.id,
              createdAt: created.createdAt,
            },
          },
          tx,
        );
        return created;
      });
      return toItem(row, this.clock.now(), license.warnDays);
    } catch (err) {
      // Hai người tạo cùng username một lúc: index unique một phần chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
  }
}
