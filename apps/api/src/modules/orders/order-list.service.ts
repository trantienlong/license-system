import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AdminRole,
  type CustomerOrdersQuery,
  EXPORT_MAX_ROWS,
  ErrorCode,
  ORDER_STATUS_LABELS,
  ORDER_TYPE_LABELS,
  type OrderListItem,
  type OrderListQuery,
  type OrderPerson,
  type Paginated,
  formatDuration,
} from '@license-system/shared';
import type { Response } from 'express';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { startOfVnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type ExportColumn, ExportService, rowsInIdOrder } from '../exports/export.service';
import { ORDER_SELECT, toOrderItem } from './orders.service';
import { type ReceiptImage, ReceiptImageService } from './receipt-image.service';

/** Cột của một dòng đơn: cột của `OrderItem`, khóa ảnh biên lai (chỉ để biết có ảnh), khách, tên gói. */
const LIST_SELECT = {
  ...ORDER_SELECT,
  receiptImageKey: true,
  customer: { select: { id: true, code: true, fullName: true } },
  plan: { select: { name: true } },
} as const satisfies Prisma.OrderSelect;

type ListRow = Prisma.OrderGetPayload<{ select: typeof LIST_SELECT }>;

/** Mới nhất trước; cùng thời điểm tạo thì `id` giảm dần, để thứ tự giữa các trang ổn định. */
const ORDER_BY: Prisma.OrderOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];

const PERSON_SELECT = { id: true, fullName: true } as const satisfies Prisma.AdminUserSelect;

function dateOrNull(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

/** Cột của file `don-hang` (UX 3.8), cho `GET /orders` và `GET /customers/:id/orders`. */
const EXPORT_COLUMNS: readonly ExportColumn<OrderListItem>[] = [
  { header: 'Mã CK', width: 14, value: (item) => item.transferCode },
  { header: 'Mã khách', width: 12, value: (item) => item.customer.code },
  { header: 'Khách', width: 28, value: (item) => item.customer.fullName },
  { header: 'Loại', width: 10, value: (item) => ORDER_TYPE_LABELS[item.type] },
  {
    header: 'Gói / thời hạn',
    width: 20,
    value: (item) => item.planName ?? formatDuration(item.durationValue, item.durationUnit),
  },
  { header: 'Thực thu', width: 14, type: 'money', value: (item) => item.amountReceived },
  { header: 'Trạng thái', width: 18, value: (item) => ORDER_STATUS_LABELS[item.status] },
  { header: 'Người tạo', width: 24, value: (item) => item.createdBy?.fullName ?? null },
  { header: 'Người xác nhận', width: 24, value: (item) => item.confirmedBy?.fullName ?? null },
  { header: 'Ngày tạo', width: 18, type: 'datetime', value: (item) => new Date(item.createdAt) },
  { header: 'Ngày thu', width: 18, type: 'datetime', value: (item) => dateOrNull(item.paidAt) },
];

/** Paging của query: trang (từ 1) và số dòng mỗi trang. */
type PageQuery = Pick<CustomerOrdersQuery, 'page' | 'pageSize'>;

/** Ngoài phạm vi, không tồn tại, sai dạng, không có ảnh: cùng một lỗi (không lộ bản ghi có tồn tại). */
function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

/**
 * Bộ lọc của `GET /orders` (chưa gồm phạm vi). `createdById` chỉ có tác dụng với ADMIN: STAFF gửi
 * thì bỏ qua (không giao với phạm vi, không lỗi). Khoảng ngày là ngày VN, tính cả hai đầu:
 * `[00:00 VN ngày from, 00:00 VN ngày sau to)`, so theo `dateField`; đơn có `paidAt` null không khớp
 * khi lọc theo ngày thu.
 */
export function orderListFilters(query: OrderListQuery, user: ScopeUser): Prisma.OrderWhereInput[] {
  const filters: Prisma.OrderWhereInput[] = [];
  if (query.status) {
    filters.push({ status: query.status });
  }
  if (query.planId) {
    filters.push({ planId: query.planId });
  }
  if (user.role === AdminRole.ADMIN && query.createdById) {
    filters.push({ createdById: query.createdById });
  }
  if (query.from || query.to) {
    const range: Prisma.DateTimeFilter = {
      ...(query.from && { gte: startOfVnDate(query.from) }),
      ...(query.to && { lt: vnStartOfDayAfter(startOfVnDate(query.to), 1) }),
    };
    filters.push(query.dateField === 'paidAt' ? { paidAt: range } : { createdAt: range });
  }
  return filters;
}

/**
 * Dòng đơn trả cho người gọi. STAFF không nhận khóa `creditedToId`, `commissionRate` khi đơn không
 * tính doanh số cho chính họ (FR-106: nhân viên chỉ xem doanh số, hoa hồng của mình; khách có thể đã
 * chuyển người phụ trách).
 */
function toListItem(
  row: ListRow,
  people: ReadonlyMap<string, OrderPerson>,
  user: ScopeUser,
): OrderListItem {
  const { receiptImageKey, customer, plan, ...order } = row;
  const item: OrderListItem = {
    ...toOrderItem(order),
    customer,
    planName: plan?.name ?? null,
    createdBy: people.get(order.createdById) ?? null,
    confirmedBy: order.confirmedById === null ? null : (people.get(order.confirmedById) ?? null),
    hasReceiptImage: receiptImageKey !== null,
  };
  if (user.role !== AdminRole.ADMIN && order.creditedToId !== user.id) {
    delete item.creditedToId;
    delete item.commissionRate;
  }
  return item;
}

/**
 * Đọc đơn (Story 2.12, FR-51, FR-53): danh sách đơn có lọc, lịch sử giao dịch của một khách, một đơn
 * và ảnh biên lai. Chỉ đọc: không ghi DB, không ghi nhật ký. Mọi truy vấn đi qua `CustomerScopeService`
 * (đơn chỉ thấy khi khách của đơn trong phạm vi); ngoài phạm vi, không tồn tại hoặc id sai dạng: 404
 * `NOT_FOUND`. Tách khỏi `OrdersService` (như `OrderPaymentService`) để không đổi constructor và spec
 * của nó.
 */
@Injectable()
export class OrderListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly receipts: ReceiptImageService,
    private readonly exports: ExportService,
  ) {}

  /** `GET /orders`: đơn trong phạm vi khớp mọi bộ lọc, mới nhất trước, có phân trang. */
  list(query: OrderListQuery, user: ScopeUser): Promise<Paginated<OrderListItem>> {
    return this.page(
      this.scope.orderWhere(user, { AND: orderListFilters(query, user) }),
      query,
      user,
    );
  }

  /**
   * `GET /customers/:id/orders`: lịch sử giao dịch của một khách trong phạm vi, mới nhất trước. Khách
   * ngoài phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404, không truy vấn đơn.
   */
  async listForCustomer(
    rawId: string,
    query: PageQuery,
    user: ScopeUser,
  ): Promise<Paginated<OrderListItem>> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    return this.page(this.scope.orderWhere(user, { customerId: customer.id }), query, user);
  }

  /**
   * `GET /orders?format=xlsx` (Story 6.1, FR-53): file `don-hang` của mọi đơn khớp đúng bộ lọc và phạm
   * vi của `list`, mới nhất trước (bỏ qua `page`, `pageSize`).
   */
  exportList(query: OrderListQuery, user: ScopeUser, res: Response): Promise<void> {
    return this.exportWhere(
      this.scope.orderWhere(user, { AND: orderListFilters(query, user) }),
      user,
      res,
    );
  }

  /**
   * `GET /customers/:id/orders?format=xlsx` (Story 6.1): file `don-hang` của lịch sử giao dịch một
   * khách. Khách ngoài phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404 trước khi gửi byte nào.
   */
  async exportForCustomer(rawId: string, user: ScopeUser, res: Response): Promise<void> {
    const customer = await this.scope.findCustomerOrThrow(user, rawId);
    await this.exportWhere(this.scope.orderWhere(user, { customerId: customer.id }), user, res);
  }

  /** `GET /orders/:id`: một đơn trong phạm vi, cùng dạng dòng của danh sách. */
  async get(rawId: string, user: ScopeUser): Promise<OrderListItem> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    const row = await this.prisma.order.findFirst({
      where: this.scope.orderWhere(user, { id }),
      select: LIST_SELECT,
    });
    if (!row) {
      throw notFound();
    }
    const [item] = await this.toItems([row], user);
    return item!;
  }

  /**
   * `GET /orders/:id/receipt-image`: ảnh biên lai của một đơn trong phạm vi. Đơn không có ảnh, file đã
   * mất hoặc nội dung không phải ảnh: 404 như đơn không tồn tại.
   */
  async receiptImage(rawId: string, user: ScopeUser): Promise<ReceiptImage> {
    const order = await this.scope.findOrderOrThrow(user, rawId);
    if (order.receiptImageKey === null) {
      throw notFound();
    }
    const image = await this.receipts.read(order.receiptImageKey);
    if (image === null) {
      throw notFound();
    }
    return image;
  }

  /** Một trang đơn của `where` (đã gồm phạm vi): `count` và `findMany` cùng điều kiện. */
  private async page(
    where: Prisma.OrderWhereInput,
    query: PageQuery,
    user: ScopeUser,
  ): Promise<Paginated<OrderListItem>> {
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        select: LIST_SELECT,
        orderBy: ORDER_BY,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: await this.toItems(rows, user),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * File của `where` (đã gồm phạm vi): chụp danh sách id theo thứ tự của danh sách (tối đa
   * `EXPORT_MAX_ROWS` + 1: vượt thì 413 trước khi gửi byte nào), rồi đọc chi tiết theo lô trong phạm
   * vi, dòng dựng bằng `toItems` như danh sách JSON.
   */
  private async exportWhere(
    where: Prisma.OrderWhereInput,
    user: ScopeUser,
    res: Response,
  ): Promise<void> {
    const snapshot = await this.prisma.order.findMany({
      where,
      orderBy: ORDER_BY,
      select: { id: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    this.exports.assertWithinLimit(snapshot.length);
    await this.exports.stream(res, {
      fileName: 'don-hang',
      sheetName: 'Đơn hàng',
      columns: EXPORT_COLUMNS,
      rowsIterator: rowsInIdOrder(
        snapshot.map((row) => row.id),
        async (chunk) =>
          this.toItems(
            await this.prisma.order.findMany({
              where: this.scope.orderWhere(user, { id: { in: chunk } }),
              select: LIST_SELECT,
            }),
            user,
          ),
        (item) => item.id,
      ),
    });
  }

  /**
   * Dựng dòng đơn, đọc tên người tạo và người xác nhận của cả trang bằng một truy vấn (Order không có
   * relation tới AdminUser). Không lọc `deletedAt`: lịch sử giữ tên người dùng đã xóa mềm.
   */
  private async toItems(rows: readonly ListRow[], user: ScopeUser): Promise<OrderListItem[]> {
    const ids = [
      ...new Set(
        rows.flatMap((row) =>
          row.confirmedById === null ? [row.createdById] : [row.createdById, row.confirmedById],
        ),
      ),
    ];
    const people =
      ids.length === 0
        ? []
        : await this.prisma.adminUser.findMany({
            where: { id: { in: ids } },
            select: PERSON_SELECT,
          });
    const byId = new Map(people.map((person) => [person.id, person]));
    return rows.map((row) => toListItem(row, byId, user));
  }
}
