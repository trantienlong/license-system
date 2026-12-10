import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AuditAction,
  AuditEntityType,
  DISCOUNT_REJECT_REASON_LABELS,
  DiscountRejectReason,
  type DurationUnit,
  ErrorCode,
  ORDER_PLAN_UNAVAILABLE_MESSAGE,
  type OrderCreate,
  type OrderItem,
  type OrderQuote,
  type OrderQuoteResult,
  OrderStatus,
  type OrderTerms,
  OrderType,
  calcDiscount,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { computeNewExpiry } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { discountRejection } from '../discount-codes/discount-rules';
import { SettingsService } from '../settings/settings.service';
import { TransferCodeGenerator } from './transfer-code';

/**
 * Không gian khóa advisory (khóa thứ nhất, int4) của mã chuyển khoản, để không đụng khóa advisory
 * của tính năng khác (`PLAN_LOCK_NS`). Khóa thứ hai là `hashtext(mã)`.
 */
export const TRANSFER_CODE_LOCK_NS = 0x4f_52_44_52; // "ORDR"

/** Số lần sinh lại tối đa khi mã chuyển khoản trùng đơn đã có. */
export const TRANSFER_CODE_MAX_ATTEMPTS = 10;

const ORDER_SELECT = {
  id: true,
  customerId: true,
  transferCode: true,
  type: true,
  status: true,
  planId: true,
  durationValue: true,
  durationUnit: true,
  listPrice: true,
  discountCodeId: true,
  discountAmount: true,
  amountDue: true,
  note: true,
  createdById: true,
  createdAt: true,
  cancelledById: true,
  cancelledAt: true,
} as const satisfies Prisma.OrderSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

/** Cột của mã giảm giá mà quy tắc hiệu lực và tính tiền giảm đọc. */
const DISCOUNT_SELECT = {
  id: true,
  type: true,
  value: true,
  isActive: true,
  startsAt: true,
  endsAt: true,
  maxUses: true,
  usedCount: true,
  planIds: true,
} as const satisfies Prisma.DiscountCodeSelect;

/** Client đọc được gói và mã giảm giá: `PrismaService` hoặc client của transaction đang chạy. */
type PricingDb = Pick<Prisma.TransactionClient, 'plan' | 'discountCode'>;

/** Điều khoản đơn đã chốt: thời hạn, giá, tiền giảm và số phải trả (VND, số nguyên). */
interface PricedTerms {
  planId: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  listPrice: number;
  discountCodeId: string | null;
  discountAmount: number;
  amountDue: number;
}

/** Khách của đơn: id và mốc kích hoạt đầu tiên (quyết định loại đơn). */
export interface OrderCustomer {
  id: string;
  firstActivatedAt: Date | null;
}

/** Điều khoản của đơn cần tạo, kèm ghi chú (body `POST /orders`; phần `order` khi tạo khách thì không có). */
export type OrderCreateTerms = OrderTerms & { note?: string | null };

/** Ngoài phạm vi, đã xóa, không tồn tại, sai dạng: cùng một lỗi (không lộ bản ghi có tồn tại). */
function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function discountInvalid(reason: DiscountRejectReason): AppException {
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    ErrorCode.DISCOUNT_INVALID,
    { reason },
    DISCOUNT_REJECT_REASON_LABELS[reason],
  );
}

function toOrderItem(row: OrderRow): OrderItem {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
  };
}

/**
 * Đơn hàng (FR-40, FR-41, FR-43, FR-46, FR-50). Một nơi tính tiền (`price`) cho báo giá, tạo đơn và
 * tạo khách "Chờ thanh toán". Mọi truy vấn khách, đơn đi qua `CustomerScopeService`; ngoài phạm vi
 * thì 404, không ghi gì. Không đổi hạn dùng, `firstActivatedAt`, `isTrial`, gói hiện tại hay số máy
 * của khách (AGENTS.md quy tắc 3), không đổi `usedCount` của mã giảm giá: xác nhận đơn (Story 2.9)
 * mới làm. Tạo và hủy đơn ghi đúng một dòng nhật ký có `customerId` trong cùng transaction.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly codes: TransferCodeGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Báo giá (FR-46): giá gốc, tiền giảm, số phải trả và hạn trước → sau nếu xác nhận ngay bây giờ.
   * Chỉ đọc. Không có khách thì hạn trước là null và hạn mới tính từ hôm nay (giờ VN).
   */
  async quote(input: OrderQuote, user: AdminMe): Promise<OrderQuoteResult> {
    const now = this.clock.now();
    let current: Date | null = null;
    if (input.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: this.scope.customerWhere(user, { id: input.customerId }),
        select: { expiresAt: true },
      });
      if (!customer) {
        throw notFound();
      }
      current = customer.expiresAt;
    }
    const priced = await this.price(this.prisma, input, now);
    return {
      listPrice: priced.listPrice,
      discountAmount: priced.discountAmount,
      amountDue: priced.amountDue,
      prevExpiresAt: current?.toISOString() ?? null,
      newExpiresAt: computeNewExpiry(
        current,
        now,
        priced.durationValue,
        priced.durationUnit,
      ).toISOString(),
    };
  }

  /**
   * Tạo đơn chờ thanh toán cho khách có sẵn (FR-40). Khóa dòng khách (`SELECT … FOR UPDATE`) rồi đọc
   * lại trong phạm vi; ngoài phạm vi thì 404.
   */
  async create(input: OrderCreate, user: AdminMe): Promise<OrderItem> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${input.customerId}::uuid FOR UPDATE`;
      const customer = await tx.customer.findFirst({
        where: this.scope.customerWhere(user, { id: input.customerId }),
        select: { id: true, firstActivatedAt: true },
      });
      if (!customer) {
        throw notFound();
      }
      return this.createForCustomer(tx, customer, input, user);
    });
  }

  /**
   * Tạo đơn `PENDING` cho `customer` trong transaction `tx` của người gọi: loại `NEW` khi khách chưa
   * từng kích hoạt, ngược lại `RENEWAL`; thời hạn, giá, mã giảm giá chốt lúc tạo; mã chuyển khoản
   * duy nhất; nhật ký `ORDER_CREATE`. Người gọi đã kiểm phạm vi của khách. `fieldPrefix` đặt trước
   * tên trường của lỗi gói (`order.` khi tạo khách).
   */
  async createForCustomer(
    tx: Prisma.TransactionClient,
    customer: OrderCustomer,
    terms: OrderCreateTerms,
    user: AdminMe,
    fieldPrefix = '',
  ): Promise<OrderItem> {
    const now = this.clock.now();
    const priced = await this.price(tx, terms, now, fieldPrefix);
    const { transferCodePrefix } = await this.settings.get('license');
    const transferCode = await this.transferCode(tx, transferCodePrefix);
    const row = await tx.order.create({
      data: {
        transferCode,
        customerId: customer.id,
        type: customer.firstActivatedAt === null ? OrderType.NEW : OrderType.RENEWAL,
        ...priced,
        status: OrderStatus.PENDING,
        note: terms.note ?? null,
        createdById: user.id,
      },
      select: ORDER_SELECT,
    });
    const item = toOrderItem(row);
    await this.audit.log(
      {
        action: AuditAction.ORDER_CREATE,
        entityType: AuditEntityType.ORDER,
        entityId: item.id,
        customerId: customer.id,
        after: item,
      },
      tx,
    );
    return item;
  }

  /**
   * Hủy đơn chờ (FR-43). Khóa dòng đơn trước (thứ tự khóa architecture 6.4) rồi đọc lại trong phạm
   * vi; ngoài phạm vi thì 404, đơn không còn chờ thì 409 `ORDER_NOT_PENDING` (không ghi gì).
   */
  async cancel(rawId: string, user: AdminMe): Promise<OrderItem> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const current = await tx.order.findFirst({
        where: this.scope.orderWhere(user, { id }),
        select: { id: true, customerId: true, status: true },
      });
      if (!current) {
        throw notFound();
      }
      if (current.status !== OrderStatus.PENDING) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.ORDER_NOT_PENDING);
      }
      const next = {
        status: OrderStatus.CANCELLED,
        cancelledById: user.id,
        cancelledAt: this.clock.now(),
      };
      const row = await tx.order.update({ where: { id }, data: next, select: ORDER_SELECT });
      await this.audit.log(
        {
          action: AuditAction.ORDER_CANCEL,
          entityType: AuditEntityType.ORDER,
          entityId: id,
          customerId: current.customerId,
          before: { status: OrderStatus.PENDING },
          after: next,
        },
        tx,
      );
      return toOrderItem(row);
    });
  }

  /**
   * Thời hạn, giá và tiền giảm của điều khoản tại `now`. Có gói: gói phải chưa xóa và đang bán (mọi
   * vai trò), không thì 400 ở trường `planId`; lấy thời hạn, giá của gói. Không gói: trường tự nhập
   * (schema đã bắt đủ). Có mã giảm giá: mã bị từ chối thì 422 `DISCOUNT_INVALID` với lý do.
   */
  private async price(
    db: PricingDb,
    terms: OrderTerms,
    now: Date,
    fieldPrefix = '',
  ): Promise<PricedTerms> {
    let planId: string | null = null;
    let durationValue: number;
    let durationUnit: DurationUnit;
    let listPrice: number;
    if (terms.planId) {
      const plan = await db.plan.findFirst({
        where: { id: terms.planId, deletedAt: null, isActive: true },
        select: { id: true, durationValue: true, durationUnit: true, price: true },
      });
      if (!plan) {
        throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
          fields: [{ field: `${fieldPrefix}planId`, message: ORDER_PLAN_UNAVAILABLE_MESSAGE }],
        });
      }
      planId = plan.id;
      durationValue = plan.durationValue;
      durationUnit = plan.durationUnit;
      listPrice = plan.price;
    } else {
      if (
        terms.durationValue === undefined ||
        terms.durationValue === null ||
        terms.durationUnit === undefined ||
        terms.durationUnit === null ||
        terms.listPrice === undefined ||
        terms.listPrice === null
      ) {
        // `orderTermsSchema` đã chặn: tới đây là lỗi lập trình.
        throw new Error('Điều khoản đơn thiếu gói hoặc thời hạn và giá.');
      }
      durationValue = terms.durationValue;
      durationUnit = terms.durationUnit;
      listPrice = terms.listPrice;
    }

    let discountCodeId: string | null = null;
    let discountAmount = 0;
    if (terms.discountCode) {
      const row = await db.discountCode.findFirst({
        where: { code: terms.discountCode, deletedAt: null },
        select: DISCOUNT_SELECT,
      });
      if (row === null) {
        throw discountInvalid(DiscountRejectReason.NOT_FOUND);
      }
      const reason = discountRejection(row, planId, now);
      if (reason !== null) {
        throw discountInvalid(reason);
      }
      discountCodeId = row.id;
      discountAmount = calcDiscount(listPrice, row);
    }

    return {
      planId,
      durationValue,
      durationUnit,
      listPrice,
      discountCodeId,
      discountAmount,
      amountDue: listPrice - discountAmount,
    };
  }

  /**
   * Mã chuyển khoản chưa có đơn nào dùng: tiền tố cấu hình + 6 ký tự ngẫu nhiên, thử tối đa 10 lần.
   * Mỗi lần khóa advisory theo mã rồi mới kiểm: hai transaction sinh trùng một mã thì transaction
   * sau chờ transaction trước kết thúc, thấy dòng đã commit và sinh lại; nên `order.create` không
   * bao giờ vấp unique `transferCode` (P2002). Hết 10 lần thì lỗi hệ thống (500).
   */
  private async transferCode(tx: Prisma.TransactionClient, prefix: string): Promise<string> {
    for (let attempt = 0; attempt < TRANSFER_CODE_MAX_ATTEMPTS; attempt += 1) {
      const code = prefix + this.codes.suffix();
      // pg_advisory_xact_lock trả void: dùng $executeRaw, không dùng $queryRaw.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRANSFER_CODE_LOCK_NS}::int4, hashtext(${code}))`;
      const taken = await tx.order.findUnique({
        where: { transferCode: code },
        select: { id: true },
      });
      if (!taken) {
        return code;
      }
    }
    throw new Error(
      `Không sinh được mã chuyển khoản chưa dùng sau ${TRANSFER_CODE_MAX_ATTEMPTS} lần thử.`,
    );
  }
}
