import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AdminRole,
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  CUSTOMER_STATUS_LABELS,
  CUSTOMER_TRANSFER_TARGET_MESSAGE,
  type CustomerAuditQuery,
  CustomerActivation,
  type CustomerCounts,
  type CustomerCreate,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  type CustomerListItem,
  type CustomerListQuery,
  type CustomerLock,
  type CustomerSetExpiry,
  type CustomerSort,
  CustomerStatusFilter,
  type CustomerTempPassword,
  type CustomerTransferOwner,
  type CustomerTransferOwnerResult,
  type CustomerTrialDays,
  type CustomerUpdate,
  DurationUnit,
  EXPORT_MAX_ROWS,
  ErrorCode,
  type OrderItem,
  type Paginated,
  RECEIPT_IMAGE_UNEXPECTED_MESSAGE,
} from '@license-system/shared';
import type { Response } from 'express';
import { AuditService } from '../../common/audit/audit.service';
import { generateTempPassword, hashPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import {
  computeNewExpiry,
  daysLeft,
  endOfVnDay,
  startOfVnDate,
  vnStartOfDayAfter,
} from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import { type Prisma, SessionEndReason } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import type { MemoryFile } from '../files/uploaded-file';
import {
  type CreatedNotification,
  NotificationsService,
} from '../notifications/notifications.service';
import { OrdersService } from '../orders/orders.service';
import { ReceiptImageService } from '../orders/receipt-image.service';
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

/**
 * Cột của trang chi tiết (Story 2.5): dòng danh sách cộng ghi chú, ngày kích hoạt đầu tiên, thông
 * tin khóa và cờ buộc đổi mật khẩu (cho nhật ký reset, không trả ra API).
 */
const DETAIL_SELECT = {
  ...ROW_SELECT,
  note: true,
  firstActivatedAt: true,
  lockedReason: true,
  lockedAt: true,
  mustChangePassword: true,
} as const satisfies Prisma.CustomerSelect;

const ADMIN_DETAIL_SELECT = {
  ...DETAIL_SELECT,
  createdBy: PERSON_SELECT,
  owner: PERSON_SELECT,
} as const satisfies Prisma.CustomerSelect;

type CustomerDetailRow = CustomerRow & Prisma.CustomerGetPayload<{ select: typeof DETAIL_SELECT }>;

/** Trường sửa được qua `PATCH /customers/:id`, ở dạng so sánh được với giá trị hiện tại. */
type EditableFields = Required<CustomerUpdate>;
type EditableKey = keyof EditableFields;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'fullName',
  'username',
  'phone',
  'email',
  'note',
  'maxDevices',
];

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

/** Ngoài phạm vi, đã xóa, không tồn tại, sai dạng: cùng một lỗi (không lộ khách có tồn tại). */
function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

/**
 * id của URL ở dạng chữ thường như trong DB (`entityId`, `customerId` của nhật ký khớp id đó).
 * Không phải UUID thì 404 trước khi chạm DB.
 */
function parseCustomerId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

function editableFields(row: CustomerDetailRow): EditableFields {
  return {
    fullName: row.fullName,
    username: row.username,
    phone: row.phone,
    email: row.email,
    note: row.note,
    maxDevices: row.maxDevices,
  };
}

/** Các trường của `input` khác giá trị hiện tại (trường không gửi thì bỏ qua). */
function changedFields(current: EditableFields, input: CustomerUpdate): Partial<EditableFields> {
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

/** Trạng thái khóa của khách, cho `before` / `after` của nhật ký khóa, mở khóa. */
function lockFields(row: Pick<CustomerDetailRow, 'locked' | 'lockedReason' | 'lockedAt'>) {
  return { locked: row.locked, lockedReason: row.lockedReason, lockedAt: row.lockedAt };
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

function dateOrNull(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

/** Cột của file `khach-hang` (UX 3.3), cho mọi vai trò. */
const EXPORT_COLUMNS: readonly ExportColumn<CustomerListItem>[] = [
  { header: 'Mã', width: 12, value: (item) => item.code },
  { header: 'Họ tên', width: 28, value: (item) => item.fullName },
  { header: 'Username', width: 20, value: (item) => item.username },
  { header: 'Gói', width: 20, value: (item) => item.plan?.name ?? null },
  { header: 'Hết hạn', width: 18, type: 'datetime', value: (item) => dateOrNull(item.expiresAt) },
  { header: 'Số ngày còn lại', width: 16, type: 'int', value: (item) => item.daysLeft },
  { header: 'Trạng thái', width: 18, value: (item) => CUSTOMER_STATUS_LABELS[item.status] },
  { header: 'Máy đang dùng', width: 15, type: 'int', value: (item) => item.activeDevices },
  { header: 'Máy tối đa', width: 12, type: 'int', value: (item) => item.maxDevices },
  {
    header: 'Đăng nhập cuối',
    width: 18,
    type: 'datetime',
    value: (item) => dateOrNull(item.lastLoginAt),
  },
];

/** Cột chỉ ADMIN có (dòng của STAFF không có khóa `createdBy`, `owner`). */
const ADMIN_EXPORT_COLUMNS: readonly ExportColumn<CustomerListItem>[] = [
  ...EXPORT_COLUMNS,
  { header: 'Người tạo', width: 24, value: (item) => item.createdBy?.fullName ?? null },
  { header: 'Người phụ trách', width: 24, value: (item) => item.owner?.fullName ?? null },
];

/** Dòng và cột của danh sách khách, dùng lại ở `GET /stats/expiring` (Story 6.4). */
export {
  ROW_SELECT as CUSTOMER_ROW_SELECT,
  ADMIN_ROW_SELECT as CUSTOMER_ADMIN_ROW_SELECT,
  toItem as toCustomerListItem,
  EXPORT_COLUMNS as CUSTOMER_EXPORT_COLUMNS,
  ADMIN_EXPORT_COLUMNS as CUSTOMER_ADMIN_EXPORT_COLUMNS,
};

/** Cột của chi tiết theo vai trò: người tạo, người phụ trách chỉ khi người gọi là ADMIN. */
function detailSelect(user: AdminMe): typeof DETAIL_SELECT | typeof ADMIN_DETAIL_SELECT {
  return user.role === AdminRole.ADMIN ? ADMIN_DETAIL_SELECT : DETAIL_SELECT;
}

function toDetail(row: CustomerDetailRow, now: Date, warnDays: number): CustomerDetail {
  return {
    ...toItem(row, now, warnDays),
    note: row.note,
    firstActivatedAt: row.firstActivatedAt?.toISOString() ?? null,
    lockedReason: row.lockedReason,
    lockedAt: row.lockedAt?.toISOString() ?? null,
  };
}

/**
 * Khách hàng (FR-13, FR-20 đến FR-27, FR-47). Mọi truy vấn khách đi qua
 * `CustomerScopeService.customerWhere` (STAFF chỉ thấy khách mình phụ trách); bộ lọc truyền qua tham
 * số `extra`. Trạng thái và số ngày còn lại tính bằng `customerStatus()` / `daysLeft()`; lọc và đếm
 * theo trạng thái bằng điều kiện SQL tương đương (`customerStatusWhere`). Thao tác ghi lên một khách
 * (sửa, khóa, mở khóa, reset mật khẩu, xóa, đặt hạn tùy chỉnh) khóa dòng khách (`SELECT … FOR
 * UPDATE`) rồi đọc lại trong phạm vi, ghi và ghi đúng một dòng nhật ký có `customerId` trong cùng
 * transaction. Ngoài phạm vi thì 404, không ghi gì.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly auditLogs: AuditLogsService,
    private readonly orders: OrdersService,
    private readonly receipts: ReceiptImageService,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly exports: ExportService,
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
   * `GET /customers?format=xlsx` (Story 6.1, FR-28): file `khach-hang` của mọi khách khớp đúng bộ lọc,
   * phạm vi và `sort` của `list` (bỏ qua `page`, `pageSize`; `ids` thêm điều kiện "id thuộc danh
   * sách", vẫn trong phạm vi). Chụp danh sách id trước (tối đa `EXPORT_MAX_ROWS` + 1 để biết vượt
   * giới hạn: 413 trước khi gửi byte nào), rồi đọc chi tiết theo lô trong phạm vi; dòng dựng bằng
   * `toItem` với cùng một `now` và `warnDays` nên trạng thái, số ngày còn lại giống hệt danh sách.
   * STAFF không có cột Người tạo, Người phụ trách.
   */
  async export(query: CustomerListQuery, user: AdminMe, res: Response): Promise<void> {
    const now = this.clock.now();
    const { warnDays } = await this.settings.get('license');
    const isAdmin = user.role === AdminRole.ADMIN;
    const filters = filterWhere(query, isAdmin, now, warnDays);
    const where = this.scope.customerWhere(
      user,
      query.ids ? { AND: [filters, { id: { in: query.ids } }] } : filters,
    );
    const snapshot = await this.prisma.customer.findMany({
      where,
      orderBy: orderBy(query.sort),
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    const select = isAdmin ? ADMIN_ROW_SELECT : ROW_SELECT;
    await this.exports.stream(res, {
      fileName: 'khach-hang',
      sheetName: 'Khách hàng',
      columns: isAdmin ? ADMIN_EXPORT_COLUMNS : EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id),
        async (chunk) => {
          const rows = await this.prisma.customer.findMany({
            where: this.scope.customerWhere(user, { id: { in: chunk } }),
            select,
          });
          return rows.map((row) => toItem(row, now, warnDays));
        },
        (item) => item.id,
      ),
    });
  }

  /**
   * Tạo khách (không có `activation`: chưa kích hoạt, chưa có hạn): người gọi là người tạo và người
   * phụ trách. Lấy mã,
   * ghi khách và nhật ký `CUSTOMER_CREATE` trong một transaction (số của sequence bị bỏ khi
   * transaction lỗi là chấp nhận được). Username trùng khách chưa xóa thì 409 `USERNAME_TAKEN`.
   * `activation: PENDING` (Story 2.7): tạo thêm đơn chờ thanh toán qua
   * `OrdersService.createForCustomer` trong cùng transaction (khách chưa từng kích hoạt nên đơn
   * `NEW`) và trả đơn trong `order`. `activation: ACTIVATE_NOW` (Story 2.9): tạo đơn rồi xác nhận
   * đã thu ngay (`OrdersService.confirmInTx`, ảnh biên lai `file` ghi trước transaction) và trả khách
   * đã kích hoạt cùng đơn đã hoàn tất. Lỗi phần đơn hoặc phần xác nhận rollback cả khách (và xóa
   * ảnh); thông báo `ORDER_COMPLETED_BY_STAFF` của lần xác nhận đó được đẩy realtime sau khi
   * transaction commit (Story 5.1). `activation: TRIAL` (Story 2.10, FR-55): khách dùng thử,
   * `isTrial` true, hạn `computeNewExpiry(null, now, license.trialDays, DAY)` ghi cùng lúc tạo khách;
   * không tạo đơn, không đặt `firstActivatedAt`, `currentPlanId` (đơn trả phí đầu tiên là `NEW` và
   * đặt chúng khi xác nhận). Ảnh biên lai chỉ nhận với `ACTIVATE_NOW` (400 ở `receiptImage`, trước
   * khi chạm DB). Nhật ký `CUSTOMER_CREATE` ghi chế độ trong `after.activation` (null khi không có).
   * Không có `activation` hoặc `TRIAL` thì không có khóa `order`.
   */
  async create(
    input: CustomerCreate,
    user: AdminMe,
    file?: MemoryFile,
  ): Promise<CustomerCreateResult> {
    const activateNow = input.activation === CustomerActivation.ACTIVATE_NOW;
    const trial = input.activation === CustomerActivation.TRIAL;
    if (file && !activateNow) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
        fields: [{ field: 'receiptImage', message: RECEIPT_IMAGE_UNEXPECTED_MESSAGE }],
      });
    }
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
    const select = {
      ...(isAdmin ? ADMIN_ROW_SELECT : ROW_SELECT),
      note: true,
      currentPlanId: true,
    };
    // Đọc một lần: hạn thử và trạng thái trả về cùng một mốc.
    const now = this.clock.now();
    try {
      // Ảnh biên lai (chỉ "Kích hoạt ngay") ghi trước transaction, bị xóa khi transaction lỗi.
      const receiptFile = activateNow ? file : undefined;
      const { row, order, notifications } = await this.receipts.run(receiptFile, (receiptKey) =>
        this.prisma.$transaction(async (tx) => {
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
              // Dùng thử (AGENTS.md quy tắc 3): hạn chỉ qua computeNewExpiry, không cộng tay.
              ...(trial
                ? {
                    isTrial: true,
                    expiresAt: computeNewExpiry(null, now, license.trialDays, DurationUnit.DAY),
                  }
                : {}),
            },
            select,
          });
          await this.audit.log(
            {
              action: AuditAction.CUSTOMER_CREATE,
              entityType: AuditEntityType.CUSTOMER,
              entityId: created.id,
              customerId: created.id,
              after: {
                activation: input.activation ?? null,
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
          if (input.order === undefined || input.activation === undefined) {
            return {
              row: created,
              order: undefined as OrderItem | undefined,
              notifications: [] as CreatedNotification[],
            };
          }
          const pending = await this.orders.createForCustomer(
            tx,
            { id: created.id, firstActivatedAt: null },
            input.order,
            user,
            'order.',
          );
          if (!activateNow || input.payment === undefined) {
            return { row: created, order: pending, notifications: [] as CreatedNotification[] };
          }
          const confirmed = await this.orders.confirmInTx(tx, pending.id, {
            payment: input.payment,
            receiptKey,
            requireReceipt: license.requireReceiptImage,
            user,
            fieldPrefix: 'payment.',
          });
          // Đọc lại khách trong transaction: hạn, gói, số máy đã đổi khi xác nhận.
          const activated = await tx.customer.findFirstOrThrow({
            where: this.scope.customerWhere(user, { id: created.id }),
            select,
          });
          return {
            row: activated,
            order: confirmed.order,
            notifications: confirmed.notifications,
          };
        }),
      );
      // Sau commit, ngoài `receipts.run`: publish không ném, và lỗi lúc này không được xóa ảnh của
      // đơn đã hoàn tất.
      await this.notifications.publish(notifications);
      const item = toItem(row, now, license.warnDays);
      return order === undefined ? item : { ...item, order };
    } catch (err) {
      // Hai người tạo cùng username một lúc: index unique một phần chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
  }

  /**
   * Số ngày dùng thử đang cấu hình (`license.trialDays`), cho nhãn "Dùng thử N ngày" của Drawer Tạo
   * khách (Story 2.10). Không đọc dữ liệu khách nên không qua phạm vi.
   */
  async trialDays(): Promise<CustomerTrialDays> {
    const { trialDays } = await this.settings.get('license');
    return { trialDays };
  }

  /** Chi tiết một khách trong phạm vi. STAFF không nhận khóa `createdBy`, `owner`. */
  async get(rawId: string, user: AdminMe): Promise<CustomerDetail> {
    const id = parseCustomerId(rawId);
    const { warnDays } = await this.settings.get('license');
    const row = await this.prisma.customer.findFirst({
      where: this.scope.customerWhere(user, { id }),
      select: detailSelect(user),
    });
    if (!row) {
      throw notFound();
    }
    return toDetail(row, this.clock.now(), warnDays);
  }

  /**
   * Sửa các trường gửi lên (họ tên, username, SĐT, email, ghi chú, số máy tối đa). Không có gì đổi
   * thì không ghi DB, không ghi nhật ký. Username đổi mà trùng khách chưa xóa khác thì 409
   * `USERNAME_TAKEN`. Nhật ký `CUSTOMER_UPDATE` chỉ gồm các trường đổi.
   */
  async update(rawId: string, input: CustomerUpdate, user: AdminMe): Promise<CustomerDetail> {
    const id = parseCustomerId(rawId);
    const { warnDays } = await this.settings.get('license');
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const current = await this.lockInScope(tx, user, id);
        const before = editableFields(current);
        const changes = changedFields(before, input);
        const keys = Object.keys(changes) as EditableKey[];
        if (keys.length === 0) {
          return current;
        }
        if (changes.username !== undefined) {
          // Username duy nhất trên toàn bộ khách chưa xóa (không theo phạm vi); chỉ trả 409.
          const taken = await tx.customer.findFirst({
            where: { username: changes.username, deletedAt: null, id: { not: id } },
            select: { id: true },
          });
          if (taken) {
            throw usernameTaken();
          }
        }
        const updated = await tx.customer.update({
          where: { id },
          data: changes,
          select: detailSelect(user),
        });
        await this.audit.log(
          {
            action: AuditAction.CUSTOMER_UPDATE,
            entityType: AuditEntityType.CUSTOMER,
            entityId: id,
            customerId: id,
            before: pick(before, keys),
            after: changes,
          },
          tx,
        );
        return updated;
      });
      return toDetail(row, this.clock.now(), warnDays);
    } catch (err) {
      // Hai người đổi sang cùng username một lúc: index unique một phần chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw usernameTaken();
      }
      throw err;
    }
  }

  /**
   * Khóa khách với lý do (FR-25). Luôn ghi: khóa lại khách đang khóa thì đổi lý do và mốc khóa. Không
   * kết thúc phiên phần mềm (phần mềm nhận trạng thái khóa ở lần check kế tiếp, Story 3.3).
   */
  async lock(rawId: string, input: CustomerLock, user: AdminMe): Promise<CustomerDetail> {
    const id = parseCustomerId(rawId);
    const { warnDays } = await this.settings.get('license');
    const now = this.clock.now();
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockInScope(tx, user, id);
      const next = { locked: true, lockedReason: input.reason, lockedAt: now };
      const updated = await tx.customer.update({
        where: { id },
        data: next,
        select: detailSelect(user),
      });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_LOCK,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: lockFields(current),
          after: next,
        },
        tx,
      );
      return updated;
    });
    return toDetail(row, now, warnDays);
  }

  /** Mở khóa: khách về trạng thái theo hạn. Khách không bị khóa thì không ghi gì. */
  async unlock(rawId: string, user: AdminMe): Promise<CustomerDetail> {
    const id = parseCustomerId(rawId);
    const { warnDays } = await this.settings.get('license');
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockInScope(tx, user, id);
      if (!current.locked) {
        return current;
      }
      const next = { locked: false, lockedReason: null, lockedAt: null };
      const updated = await tx.customer.update({
        where: { id },
        data: next,
        select: detailSelect(user),
      });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_UNLOCK,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: lockFields(current),
          after: next,
        },
        tx,
      );
      return updated;
    });
    return toDetail(row, this.clock.now(), warnDays);
  }

  /**
   * Đặt hạn tùy chỉnh (Story 2.11, FR-47, chỉ ADMIN; architecture 6.4): `expiresAt = endOfVnDay(
   * expiryDate)` (23:59:59 giờ VN), được chọn ngày đã qua (khách thành `EXPIRED` ngay). Luôn ghi, kể
   * cả khi cùng ngày với hạn hiện tại. Chỉ đổi `expiresAt`: không đổi `firstActivatedAt`, `isTrial`,
   * gói hiện tại, số máy (khách chờ thanh toán có hạn mà vẫn chưa kích hoạt lần nào). Khóa dòng
   * khách rồi đọc lại trong phạm vi; nhật ký `CUSTOMER_SET_EXPIRY` kèm lý do.
   */
  async setExpiry(rawId: string, input: CustomerSetExpiry, user: AdminMe): Promise<CustomerDetail> {
    const id = parseCustomerId(rawId);
    const { warnDays } = await this.settings.get('license');
    // Schema đã kiểm `YYYY-MM-DD` có thật trên lịch: endOfVnDay không ném ở đây.
    const expiresAt = endOfVnDay(input.expiryDate);
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockInScope(tx, user, id);
      const updated = await tx.customer.update({
        where: { id },
        data: { expiresAt },
        select: detailSelect(user),
      });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_SET_EXPIRY,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: { expiresAt: current.expiresAt },
          after: { expiresAt, reason: input.reason },
        },
        tx,
      );
      return updated;
    });
    return toDetail(row, this.clock.now(), warnDays);
  }

  /**
   * Chuyển người phụ trách (Story 2.11, FR-13, chỉ ADMIN) trong một transaction. Nhân viên nhận phải
   * là STAFF đang hoạt động, chưa xóa (không khóa dòng `AdminUser`, architecture 6.4), ngược lại 400
   * ở `toStaffId`. Khóa các dòng khách theo id tăng dần (id lặp gộp một) rồi đọc lại trong phạm vi:
   * một khách không có hoặc đã xóa thì 404, không khách nào đổi. Chỉ đổi `ownerId` (người tạo giữ
   * nguyên); khách đã thuộc nhân viên nhận thì không ghi, không có nhật ký. Mỗi khách đổi một dòng
   * `CUSTOMER_TRANSFER_OWNER`.
   */
  async transferOwner(
    input: CustomerTransferOwner,
    user: AdminMe,
  ): Promise<CustomerTransferOwnerResult> {
    const ids = [...new Set(input.customerIds)].sort();
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.adminUser.findFirst({
        where: { id: input.toStaffId, role: AdminRole.STAFF, isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (!target) {
        throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
          fields: [{ field: 'toStaffId', message: CUSTOMER_TRANSFER_TARGET_MESSAGE }],
        });
      }
      // Từng dòng theo id tăng dần: hai lần chuyển chồng nhau không khóa chéo (deadlock).
      for (const id of ids) {
        await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
      }
      const rows = await tx.customer.findMany({
        where: this.scope.customerWhere(user, { id: { in: ids } }),
        select: { id: true, ownerId: true },
        orderBy: { id: 'asc' },
      });
      if (rows.length !== ids.length) {
        throw notFound();
      }
      const moving = rows.filter((row) => row.ownerId !== target.id);
      if (moving.length > 0) {
        await tx.customer.updateMany({
          where: { id: { in: moving.map((row) => row.id) } },
          data: { ownerId: target.id },
        });
      }
      for (const row of moving) {
        await this.audit.log(
          {
            action: AuditAction.CUSTOMER_TRANSFER_OWNER,
            entityType: AuditEntityType.CUSTOMER,
            entityId: row.id,
            customerId: row.id,
            before: { ownerId: row.ownerId },
            after: { ownerId: target.id },
          },
          tx,
        );
      }
      return { transferred: moving.length };
    });
  }

  /**
   * Đặt mật khẩu tạm mới (sinh ngẫu nhiên), bật `mustChangePassword` và kết thúc mọi phiên phần mềm
   * đang mở với lý do `PASSWORD_RESET` (FR-26). Mật khẩu tạm chỉ trả ở đây, một lần; không ghi vào
   * nhật ký hay log. Băm trước transaction: Argon2 chậm, không giữ khóa dòng trong lúc băm.
   */
  async resetPassword(rawId: string, user: AdminMe): Promise<CustomerTempPassword> {
    const id = parseCustomerId(rawId);
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);
    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockInScope(tx, user, id);
      const now = this.clock.now();
      await tx.customer.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true },
        select: { id: true },
      });
      const { count } = await tx.clientSession.updateMany({
        where: { endedAt: null, customer: this.scope.customerWhere(user, { id }) },
        data: { endedAt: now, endReason: SessionEndReason.PASSWORD_RESET },
      });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_PASSWORD_RESET,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: { mustChangePassword: current.mustChangePassword },
          after: { mustChangePassword: true, endedSessions: count },
        },
        tx,
      );
    });
    return { tempPassword };
  }

  /**
   * Xóa mềm (FR-27): khách rời danh sách, chi tiết trả 404, username được dùng lại. Không kết thúc
   * phiên, không thu hồi máy (phần mềm nhận trạng thái đã xóa ở lần check kế tiếp, Story 3.3).
   */
  async remove(rawId: string, user: AdminMe): Promise<void> {
    const id = parseCustomerId(rawId);
    await this.prisma.$transaction(async (tx) => {
      await this.lockInScope(tx, user, id);
      const deletedAt = this.clock.now();
      await tx.customer.update({ where: { id }, data: { deletedAt }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.CUSTOMER_DELETE,
          entityType: AuditEntityType.CUSTOMER,
          entityId: id,
          customerId: id,
          before: { deletedAt: null },
          after: { deletedAt },
        },
        tx,
      );
    });
  }

  /**
   * Nhật ký của một khách trong phạm vi (chỉ dòng có `customerId` của khách), mới nhất trước. STAFF
   * phụ trách khách đọc được; `GET /audit-logs` vẫn chỉ cho ADMIN.
   */
  async auditLog(
    rawId: string,
    query: CustomerAuditQuery,
    user: AdminMe,
  ): Promise<Paginated<AuditLogItem>> {
    const id = await this.idInScope(rawId, user);
    return this.auditLogs.list({ page: query.page, pageSize: query.pageSize, customerId: id });
  }

  /**
   * `GET /customers/:id/audit?format=xlsx` (Story 6.1): file `nhat-ky` của nhật ký một khách, cùng
   * kiểm tra phạm vi như `auditLog` (404 trước khi gửi byte nào).
   */
  async exportAuditLog(rawId: string, user: AdminMe, res: Response): Promise<void> {
    const id = await this.idInScope(rawId, user);
    await this.auditLogs.export({ customerId: id }, res);
  }

  /** id (chữ thường) của khách trong phạm vi; ngoài phạm vi, đã xóa, sai dạng: 404. */
  private async idInScope(rawId: string, user: AdminMe): Promise<string> {
    const id = parseCustomerId(rawId);
    const found = await this.prisma.customer.findFirst({
      where: this.scope.customerWhere(user, { id }),
      select: { id: true },
    });
    if (!found) {
      throw notFound();
    }
    return id;
  }

  /**
   * Khóa dòng khách (`SELECT … FOR UPDATE`) rồi đọc lại trong phạm vi của `user`. Không có, đã xóa
   * mềm hoặc ngoài phạm vi thì 404 (transaction rollback, không ghi gì). `id` đã qua
   * `parseCustomerId`.
   */
  private async lockInScope(
    tx: Prisma.TransactionClient,
    user: AdminMe,
    id: string,
  ): Promise<CustomerDetailRow> {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const row = await tx.customer.findFirst({
      where: this.scope.customerWhere(user, { id }),
      select: detailSelect(user),
    });
    if (!row) {
      throw notFound();
    }
    return row;
  }
}
