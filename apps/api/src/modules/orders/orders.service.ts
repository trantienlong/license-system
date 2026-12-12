import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AdminRole,
  AuditAction,
  AuditEntityType,
  DISCOUNT_REJECT_REASON_LABELS,
  DiscountRejectReason,
  type DurationUnit,
  ErrorCode,
  ORDER_PAID_AT_FUTURE_MESSAGE,
  ORDER_PAYMENT_REQUIRED_MESSAGE,
  ORDER_PAYMENT_UNEXPECTED_MESSAGE,
  ORDER_PLAN_UNAVAILABLE_MESSAGE,
  type OrderConfirmPreview,
  type OrderCreate,
  type OrderItem,
  type OrderPayment,
  type OrderQuote,
  type OrderQuoteResult,
  OrderStatus,
  type OrderTerms,
  OrderType,
  type OrderVoid,
  RECEIPT_IMAGE_UNEXPECTED_MESSAGE,
  type ValidationFieldError,
  calcDiscount,
  formatVnd,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { computeNewExpiry, vnDate, vnStartOfDayAfter } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import { NotificationType, type Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { discountRejection } from '../discount-codes/discount-rules';
import type { MemoryFile } from '../files/uploaded-file';
import {
  type CreatedNotification,
  NotificationsService,
} from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { ReceiptImageService } from './receipt-image.service';
import { TransferCodeGenerator } from './transfer-code';

/**
 * Không gian khóa advisory (khóa thứ nhất, int4) của mã chuyển khoản, để không đụng khóa advisory
 * của tính năng khác (`PLAN_LOCK_NS`). Khóa thứ hai là `hashtext(mã)`.
 */
export const TRANSFER_CODE_LOCK_NS = 0x4f_52_44_52; // "ORDR"

/** Số lần sinh lại tối đa khi mã chuyển khoản trùng đơn đã có. */
export const TRANSFER_CODE_MAX_ATTEMPTS = 10;

export const ORDER_SELECT = {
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
  amountReceived: true,
  paymentMethod: true,
  paidAt: true,
  receiptNo: true,
  prevExpiresAt: true,
  newExpiresAt: true,
  confirmedById: true,
  creditedToId: true,
  commissionRate: true,
  voidedById: true,
  voidedAt: true,
  voidReason: true,
} as const satisfies Prisma.OrderSelect;

export type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

/** Năm cột của khách mà xác nhận chụp vào `prevState` và void khôi phục lại. */
const SNAPSHOT_CUSTOMER_SELECT = {
  expiresAt: true,
  isTrial: true,
  currentPlanId: true,
  maxDevices: true,
  firstActivatedAt: true,
} as const satisfies Prisma.CustomerSelect;

type SnapshotCustomerRow = Prisma.CustomerGetPayload<{ select: typeof SNAPSHOT_CUSTOMER_SELECT }>;

/** Cột của khách mà xác nhận đọc, chụp (`prevState`) và ghi. */
const CONFIRM_CUSTOMER_SELECT = {
  ...SNAPSHOT_CUSTOMER_SELECT,
  fullName: true,
  code: true,
} as const satisfies Prisma.CustomerSelect;

/** Tiêu đề thông báo cho Admin khi nhân viên xác nhận đã thu (FR-94). */
export const ORDER_COMPLETED_BY_STAFF_TITLE = 'Nhân viên xác nhận đã thu';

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

/** Tùy chọn của `POST /orders`: `confirm=true` tạo và xác nhận ngay; ảnh biên lai (multipart). */
export interface OrderCreateOptions {
  confirm?: boolean;
  receiptImage?: MemoryFile;
}

/** Tham số của `confirmInTx`. */
export interface ConfirmInput {
  payment: OrderPayment;
  /** Khóa ảnh biên lai đã ghi qua `FileStorage`; null khi không có ảnh. */
  receiptKey: string | null;
  /** `license.requireReceiptImage` đọc trước transaction. */
  requireReceipt: boolean;
  user: AdminMe;
  /** Đặt trước tên trường của lỗi thông tin đã thu (`payment.` khi tạo cùng đơn / khách). */
  fieldPrefix: string;
}

/**
 * Kết quả của `confirmInTx`: đơn đã hoàn tất và các thông báo `ORDER_COMPLETED_BY_STAFF` thật sự vừa
 * chèn trong transaction (rỗng khi ADMIN xác nhận). Người gọi đưa `notifications` cho
 * `NotificationsService.publish` sau khi transaction commit (Story 5.1).
 */
export interface ConfirmedOrder {
  order: OrderItem;
  notifications: CreatedNotification[];
}

/** Ảnh chụp khách trước khi xác nhận (`Order.prevState`, để void khôi phục ở Story 2.11). */
interface CustomerSnapshot {
  expiresAt: string | null;
  isTrial: boolean;
  currentPlanId: string | null;
  maxDevices: number;
  firstActivatedAt: string | null;
}

/** Ảnh chụp năm cột của khách: mốc thời gian thành ISO (UTC) hoặc null. */
function toSnapshot(customer: SnapshotCustomerRow): CustomerSnapshot {
  return {
    expiresAt: customer.expiresAt?.toISOString() ?? null,
    isTrial: customer.isTrial,
    currentPlanId: customer.currentPlanId,
    maxDevices: customer.maxDevices,
    firstActivatedAt: customer.firstActivatedAt?.toISOString() ?? null,
  };
}

function isIsoOrNull(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
}

/**
 * `Order.prevState` đọc từ DB (JSON). Kiểm kiểu từng trường: sai dạng là dữ liệu hỏng, ném `Error`
 * (500, transaction rollback, không ghi gì) thay vì khôi phục khách sai.
 */
function parseSnapshot(value: Prisma.JsonValue | null): CustomerSnapshot {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const { expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt } = value;
    if (
      isIsoOrNull(expiresAt) &&
      typeof isTrial === 'boolean' &&
      (currentPlanId === null || typeof currentPlanId === 'string') &&
      typeof maxDevices === 'number' &&
      Number.isInteger(maxDevices) &&
      isIsoOrNull(firstActivatedAt)
    ) {
      return { expiresAt, isTrial, currentPlanId, maxDevices, firstActivatedAt };
    }
  }
  throw new Error('prevState của đơn sai dạng: không khôi phục được khách.');
}

function voidNotLatest(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.VOID_NOT_LATEST);
}

/**
 * Số phiếu thu `PT-YYYYMM-N…` thành `[tháng, số]`. Số cấp tăng dần khi xác nhận (`Counter` theo
 * tháng giờ VN), nên thứ tự cấp là thứ tự xác nhận. Không đúng dạng (hoặc null) thì null.
 */
function receiptRank(receiptNo: string | null): [number, number] | null {
  const match = receiptNo === null ? null : /^PT-(\d{6})-(\d+)$/.exec(receiptNo);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

/** Phiếu `a` được cấp sau phiếu `b` (đơn của `a` xác nhận sau). Thiếu số phiếu thì không so được. */
function issuedAfter(a: string | null, b: string | null): boolean {
  const [rankA, rankB] = [receiptRank(a), receiptRank(b)];
  if (rankA === null || rankB === null) {
    return false;
  }
  return rankA[0] !== rankB[0] ? rankA[0] > rankB[0] : rankA[1] > rankB[1];
}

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

function validationError(fields: ValidationFieldError[]): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, { fields });
}

export function toOrderItem(row: OrderRow): OrderItem {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    prevExpiresAt: row.prevExpiresAt?.toISOString() ?? null,
    newExpiresAt: row.newExpiresAt?.toISOString() ?? null,
    commissionRate: row.commissionRate === null ? null : Number(row.commissionRate),
    voidedAt: row.voidedAt?.toISOString() ?? null,
  };
}

/**
 * Đơn ghi vào nhật ký `ORDER_CONFIRM`: bỏ người được tính doanh số và tỉ lệ hoa hồng. Tab Nhật ký của
 * khách mở cho STAFF phụ trách, kể cả khi đơn tính cho người khác (FR-106: nhân viên chỉ xem hoa
 * hồng của mình). Hai giá trị vẫn nằm trên dòng đơn.
 */
function auditedOrder(item: OrderItem): Partial<OrderItem> {
  const audited: Partial<OrderItem> = { ...item };
  delete audited.creditedToId;
  delete audited.commissionRate;
  return audited;
}

/**
 * Đơn hàng (FR-40 đến FR-46, FR-48, FR-50, FR-94). Một nơi tính tiền (`price`) cho báo giá, tạo đơn
 * và tạo khách "Chờ thanh toán". Mọi truy vấn khách, đơn đi qua `CustomerScopeService`; ngoài phạm vi
 * thì 404, không ghi gì. Chỉ xác nhận đã thu (`confirmInTx`, architecture 6.4) và hủy giao dịch
 * (`void`, khôi phục `prevState`) đổi hạn dùng, `firstActivatedAt`, `isTrial`, gói hiện tại, số máy
 * của khách (AGENTS.md quy tắc 3) và `usedCount` của mã giảm giá. Mỗi thao tác ghi một dòng nhật ký
 * có `customerId` trong cùng transaction.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly codes: TransferCodeGenerator,
    private readonly receipts: ReceiptImageService,
    private readonly notifications: NotificationsService,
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
   * lại trong phạm vi; ngoài phạm vi thì 404. `confirm` (Gia hạn nhanh, FR-45): tạo và xác nhận đã
   * thu trong cùng một transaction (`confirmInTx`, lỗi phần xác nhận thì không còn đơn, không còn
   * ảnh); cần `payment`. Không `confirm` thì không nhận `payment` hay ảnh biên lai. Thông báo
   * `ORDER_COMPLETED_BY_STAFF` vừa ghi được đẩy realtime sau khi transaction commit (Story 5.1).
   */
  async create(
    input: OrderCreate,
    user: AdminMe,
    opts: OrderCreateOptions = {},
  ): Promise<OrderItem> {
    const { payment, ...terms } = input;
    if (opts.confirm) {
      if (payment === undefined) {
        throw validationError([{ field: 'payment', message: ORDER_PAYMENT_REQUIRED_MESSAGE }]);
      }
    } else {
      const fields: ValidationFieldError[] = [];
      if (payment !== undefined) {
        fields.push({ field: 'payment', message: ORDER_PAYMENT_UNEXPECTED_MESSAGE });
      }
      if (opts.receiptImage) {
        fields.push({ field: 'receiptImage', message: RECEIPT_IMAGE_UNEXPECTED_MESSAGE });
      }
      if (fields.length > 0) {
        throw validationError(fields);
      }
      return this.prisma.$transaction(async (tx) => {
        const customer = await this.lockCustomerInScope(tx, input.customerId, user);
        return this.createForCustomer(tx, customer, terms, user);
      });
    }

    const { requireReceiptImage } = await this.settings.get('license');
    const { order, notifications } = await this.receipts.run(opts.receiptImage, (receiptKey) =>
      this.prisma.$transaction(async (tx) => {
        const customer = await this.lockCustomerInScope(tx, input.customerId, user);
        const pending = await this.createForCustomer(tx, customer, terms, user);
        return this.confirmInTx(tx, pending.id, {
          payment,
          receiptKey,
          requireReceipt: requireReceiptImage,
          user,
          fieldPrefix: 'payment.',
        });
      }),
    );
    // Sau commit, ngoài `receipts.run`: publish không ném, và lỗi lúc này không được xóa ảnh của
    // đơn đã hoàn tất.
    await this.notifications.publish(notifications);
    return order;
  }

  /**
   * Xác nhận đã thu một đơn chờ (`POST /orders/:id/confirm`, FR-44). Thứ tự lỗi: id sai dạng 404
   * (trước mọi thứ); ảnh không phải JPEG / PNG / WebP 400; rồi các lỗi của `confirmInTx`. Ảnh ghi
   * trước transaction và bị xóa khi transaction lỗi. Thông báo `ORDER_COMPLETED_BY_STAFF` vừa ghi
   * được đẩy realtime sau khi transaction commit, trước khi trả response (Story 5.1); lỗi đẩy chỉ ghi
   * log, không đổi kết quả.
   */
  async confirm(
    rawId: string,
    payment: OrderPayment,
    file: MemoryFile | undefined,
    user: AdminMe,
  ): Promise<OrderItem> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    const { requireReceiptImage } = await this.settings.get('license');
    const { order, notifications } = await this.receipts.run(file, (receiptKey) =>
      this.prisma.$transaction((tx) =>
        this.confirmInTx(tx, id, {
          payment,
          receiptKey,
          requireReceipt: requireReceiptImage,
          user,
          fieldPrefix: '',
        }),
      ),
    );
    // Sau commit, ngoài `receipts.run`: publish không ném, và lỗi lúc này không được xóa ảnh của
    // đơn đã hoàn tất.
    await this.notifications.publish(notifications);
    return order;
  }

  /**
   * Tóm tắt của đơn chờ cho hộp xác nhận (UX mục 1 nguyên tắc 1): khách, gói, tiền và hạn trước →
   * sau nếu xác nhận ngay bây giờ (`computeNewExpiry` với `clock.now()`). Chỉ đọc. Ngoài phạm vi,
   * không tồn tại, id sai dạng: 404; đơn không còn chờ: 409 `ORDER_NOT_PENDING`.
   */
  async confirmPreview(rawId: string, user: AdminMe): Promise<OrderConfirmPreview> {
    const order = await this.scope.findOrderOrThrow(user, rawId);
    if (order.status !== OrderStatus.PENDING) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.ORDER_NOT_PENDING);
    }
    const [customer, plan] = await Promise.all([
      this.prisma.customer.findFirst({
        where: this.scope.customerWhere(user, { id: order.customerId }),
        select: { id: true, code: true, fullName: true, expiresAt: true },
      }),
      // Gói của đơn ở mọi trạng thái (đã ngừng bán, đã xóa): đơn đã chốt điều khoản lúc tạo.
      order.planId === null
        ? null
        : this.prisma.plan.findUnique({ where: { id: order.planId }, select: { name: true } }),
    ]);
    if (!customer) {
      throw notFound();
    }
    return {
      orderId: order.id,
      transferCode: order.transferCode,
      type: order.type,
      customer: { id: customer.id, code: customer.code, fullName: customer.fullName },
      planName: plan?.name ?? null,
      durationValue: order.durationValue,
      durationUnit: order.durationUnit,
      listPrice: order.listPrice,
      discountAmount: order.discountAmount,
      amountDue: order.amountDue,
      prevExpiresAt: customer.expiresAt?.toISOString() ?? null,
      newExpiresAt: computeNewExpiry(
        customer.expiresAt,
        this.clock.now(),
        order.durationValue,
        order.durationUnit,
      ).toISOString(),
    };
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
   * Xác nhận đã thu trong transaction `tx` của người gọi (architecture 6.4, FR-44, FR-46, FR-94):
   * `confirm`, Gia hạn nhanh (`create` với `confirm`) và tạo khách "Kích hoạt ngay" dùng chung.
   * Khóa dòng theo thứ tự `Order` → `Customer` → `DiscountCode` → `Counter`, kiểm phạm vi sau khi
   * khóa. Thứ tự lỗi: `paidAt` sau hôm nay (giờ VN) 400; đơn ngoài phạm vi 404; đơn không còn chờ
   * 409 `ORDER_NOT_PENDING`; khách ngoài phạm vi 404; thiếu ảnh khi bắt buộc 422 `RECEIPT_REQUIRED`;
   * mã giảm giá hết lượt 422 `DISCOUNT_EXHAUSTED`. Hạn mới chỉ bằng `computeNewExpiry`; số phiếu thu
   * `PT-YYYYMM-NNNN` theo tháng giờ VN; người được tính doanh số là STAFF xác nhận, hoặc người tạo
   * đơn khi ADMIN xác nhận, với tỉ lệ hoa hồng hiện tại của người đó; nhật ký `ORDER_CONFIRM`;
   * STAFF xác nhận thì mỗi Admin đang hoạt động một thông báo `ORDER_COMPLETED_BY_STAFF`, ghi qua
   * `NotificationsService.create` (bỏ dòng trùng). Trả đơn cùng các thông báo vừa chèn; người gọi
   * đẩy chúng bằng `NotificationsService.publish` sau khi transaction commit (Story 5.1).
   */
  async confirmInTx(
    tx: Prisma.TransactionClient,
    orderId: string,
    { payment, receiptKey, requireReceipt, user, fieldPrefix }: ConfirmInput,
  ): Promise<ConfirmedOrder> {
    const now = this.clock.now();
    const paidAt = payment.paidAt ? new Date(payment.paidAt) : now;
    // Sau hôm nay = từ 00:00 giờ VN ngày mai (cả giây cuối 23:59:59.xxx vẫn là hôm nay).
    if (paidAt.getTime() >= vnStartOfDayAfter(now, 1).getTime()) {
      throw validationError([
        { field: `${fieldPrefix}paidAt`, message: ORDER_PAID_AT_FUTURE_MESSAGE },
      ]);
    }

    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: this.scope.orderWhere(user, { id: orderId }),
      select: {
        id: true,
        customerId: true,
        transferCode: true,
        status: true,
        planId: true,
        durationValue: true,
        durationUnit: true,
        discountCodeId: true,
        createdById: true,
      },
    });
    if (!order) {
      throw notFound();
    }
    if (order.status !== OrderStatus.PENDING) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.ORDER_NOT_PENDING);
    }

    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${order.customerId}::uuid FOR UPDATE`;
    const customer = await tx.customer.findFirst({
      where: this.scope.customerWhere(user, { id: order.customerId }),
      select: CONFIRM_CUSTOMER_SELECT,
    });
    if (!customer) {
      throw notFound();
    }
    if (requireReceipt && receiptKey === null) {
      throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.RECEIPT_REQUIRED);
    }

    if (order.discountCodeId !== null) {
      // Hiệu lực của mã đã chốt lúc tạo đơn: lúc xác nhận chỉ kiểm còn lượt, cộng lượt nguyên tử.
      const counted = await tx.$executeRaw`
        UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1
        WHERE "id" = ${order.discountCodeId}::uuid
          AND ("maxUses" IS NULL OR "usedCount" < "maxUses")`;
      if (counted === 0) {
        throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.DISCOUNT_EXHAUSTED);
      }
    }

    const newExpiresAt = computeNewExpiry(
      customer.expiresAt,
      now,
      order.durationValue,
      order.durationUnit,
    );
    // Gói của đơn ở mọi trạng thái (đã ngừng bán, đã xóa): đơn đã chốt điều khoản lúc tạo.
    const plan =
      order.planId === null
        ? null
        : await tx.plan.findUnique({ where: { id: order.planId }, select: { maxDevices: true } });
    const prevState = toSnapshot(customer);
    const nextCustomer = {
      expiresAt: newExpiresAt,
      firstActivatedAt: customer.firstActivatedAt ?? now,
      isTrial: false,
      currentPlanId: order.planId,
      // Không tự giảm số máy đã sửa tay; đơn tự nhập (không gói) giữ nguyên.
      maxDevices: plan ? Math.max(customer.maxDevices, plan.maxDevices) : customer.maxDevices,
    };
    await tx.customer.update({
      where: { id: order.customerId },
      data: nextCustomer,
      select: { id: true },
    });

    const month = vnDate(now).replace(/-/g, '').slice(0, 6);
    const [counter] = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "Counter" ("key", "value") VALUES (${`receipt:${month}`}, 1)
      ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1
      RETURNING "value"`;
    const receiptNo = `PT-${month}-${String(counter!.value).padStart(4, '0')}`;

    const creditedToId = user.role === AdminRole.STAFF ? user.id : order.createdById;
    const credited = await tx.adminUser.findUnique({
      where: { id: creditedToId },
      select: { commissionRate: true },
    });
    const row = await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.COMPLETED,
        amountReceived: payment.amountReceived,
        paidAt,
        paymentMethod: payment.paymentMethod,
        receiptImageKey: receiptKey,
        receiptNo,
        prevExpiresAt: customer.expiresAt,
        newExpiresAt,
        prevState: { ...prevState },
        creditedToId,
        commissionRate: credited?.commissionRate ?? 0,
        confirmedById: user.id,
      },
      select: ORDER_SELECT,
    });
    const item = toOrderItem(row);

    await this.audit.log(
      {
        action: AuditAction.ORDER_CONFIRM,
        entityType: AuditEntityType.ORDER,
        entityId: order.id,
        customerId: order.customerId,
        before: { status: OrderStatus.PENDING, customer: prevState },
        after: {
          ...auditedOrder(item),
          customer: {
            expiresAt: nextCustomer.expiresAt.toISOString(),
            isTrial: nextCustomer.isTrial,
            currentPlanId: nextCustomer.currentPlanId,
            maxDevices: nextCustomer.maxDevices,
            firstActivatedAt: nextCustomer.firstActivatedAt.toISOString(),
          },
        },
      },
      tx,
    );

    if (user.role !== AdminRole.STAFF) {
      return { order: item, notifications: [] };
    }
    const admins = await tx.adminUser.findMany({
      where: { role: AdminRole.ADMIN, isActive: true, deletedAt: null },
      select: { id: true },
    });
    const body =
      `${user.fullName} đã xác nhận thu ${formatVnd(payment.amountReceived)} của khách ` +
      `${customer.fullName} (${customer.code}), đơn ${order.transferCode}.`;
    const notifications = await this.notifications.create(
      tx,
      admins.map((admin) => ({
        recipientId: admin.id,
        type: NotificationType.ORDER_COMPLETED_BY_STAFF,
        customerId: order.customerId,
        orderId: order.id,
        title: ORDER_COMPLETED_BY_STAFF_TITLE,
        body,
        dedupeKey: `${NotificationType.ORDER_COMPLETED_BY_STAFF}:${order.id}`,
      })),
    );
    return { order: item, notifications };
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
   * Hủy giao dịch (void) đơn hoàn tất mới nhất của khách (Story 2.11, FR-48, chỉ ADMIN; architecture
   * 6.4). Khóa dòng theo thứ tự `Order` → `Customer` → `DiscountCode`, đọc lại trong phạm vi sau mỗi
   * lần khóa (không có, khách đã xóa: 404). Đơn không `COMPLETED`, `newExpiresAt` của đơn khác hạn
   * hiện tại của khách (đã có đơn sau, đã đặt hạn tùy chỉnh), hoặc khách còn đơn hoàn tất khác xác
   * nhận sau đơn này (số phiếu thu cấp sau): 409 `VOID_NOT_LATEST`, không ghi gì. Khôi phục đủ năm cột của khách từ `prevState` (một trong các luồng được đổi hạn dùng,
   * AGENTS.md quy tắc 3; không cộng ngày), trả lại một lượt mã giảm giá của đơn (chỉ khi `usedCount`
   * > 0), đơn thành `VOIDED` với người void, thời điểm (`clock.now()`), lý do; giữ `receiptNo` và các
   * cột đã thu. Nhật ký `ORDER_VOID` có `customerId`, không có người được tính doanh số, hoa hồng.
   */
  async void(rawId: string, input: OrderVoid, user: AdminMe): Promise<OrderItem> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: this.scope.orderWhere(user, { id }),
        select: {
          id: true,
          customerId: true,
          status: true,
          newExpiresAt: true,
          prevState: true,
          discountCodeId: true,
          receiptNo: true,
        },
      });
      if (!order) {
        throw notFound();
      }
      if (order.status !== OrderStatus.COMPLETED || order.newExpiresAt === null) {
        throw voidNotLatest();
      }

      await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${order.customerId}::uuid FOR UPDATE`;
      const customer = await tx.customer.findFirst({
        where: this.scope.customerWhere(user, { id: order.customerId }),
        select: SNAPSHOT_CUSTOMER_SELECT,
      });
      if (!customer) {
        throw notFound();
      }
      // So sau khi khóa khách: xác nhận đơn khác hoặc đặt hạn đang chạy thì chờ, rồi đọc hạn mới.
      if (customer.expiresAt?.getTime() !== order.newExpiresAt.getTime()) {
        throw voidNotLatest();
      }
      // Cùng hạn chưa đủ: Admin đặt hạn tùy chỉnh giữa hai lần xác nhận thì đơn cũ và đơn sau có thể
      // cùng `newExpiresAt`. Đơn mới nhất là đơn xác nhận sau cùng (số phiếu thu cấp sau cùng).
      const others = await tx.order.findMany({
        where: { customerId: order.customerId, status: OrderStatus.COMPLETED, id: { not: id } },
        select: { receiptNo: true },
      });
      if (others.some((other) => issuedAfter(other.receiptNo, order.receiptNo))) {
        throw voidNotLatest();
      }
      const prev = parseSnapshot(order.prevState);

      if (order.discountCodeId !== null) {
        await tx.$executeRaw`
          UPDATE "DiscountCode" SET "usedCount" = "usedCount" - 1
          WHERE "id" = ${order.discountCodeId}::uuid AND "usedCount" > 0`;
      }
      await tx.customer.update({
        where: { id: order.customerId },
        data: {
          expiresAt: prev.expiresAt === null ? null : new Date(prev.expiresAt),
          isTrial: prev.isTrial,
          currentPlanId: prev.currentPlanId,
          maxDevices: prev.maxDevices,
          firstActivatedAt: prev.firstActivatedAt === null ? null : new Date(prev.firstActivatedAt),
        },
        select: { id: true },
      });
      const next = {
        status: OrderStatus.VOIDED,
        voidedById: user.id,
        voidedAt: this.clock.now(),
        voidReason: input.reason,
      };
      const row = await tx.order.update({ where: { id }, data: next, select: ORDER_SELECT });
      await this.audit.log(
        {
          action: AuditAction.ORDER_VOID,
          entityType: AuditEntityType.ORDER,
          entityId: id,
          customerId: order.customerId,
          before: { status: OrderStatus.COMPLETED, customer: toSnapshot(customer) },
          after: { ...next, customer: prev },
        },
        tx,
      );
      return toOrderItem(row);
    });
  }

  /** Khóa dòng khách (`SELECT … FOR UPDATE`) rồi đọc lại trong phạm vi; ngoài phạm vi thì 404. */
  private async lockCustomerInScope(
    tx: Prisma.TransactionClient,
    customerId: string,
    user: AdminMe,
  ): Promise<OrderCustomer> {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${customerId}::uuid FOR UPDATE`;
    const customer = await tx.customer.findFirst({
      where: this.scope.customerWhere(user, { id: customerId }),
      select: { id: true, firstActivatedAt: true },
    });
    if (!customer) {
      throw notFound();
    }
    return customer;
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
