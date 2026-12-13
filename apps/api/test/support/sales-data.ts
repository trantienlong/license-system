import {
  type ClientSession,
  type Customer,
  type Device,
  type DiscountCode,
  DiscountType,
  DurationUnit,
  type Order,
  OrderStatus,
  OrderType,
  type PaymentMethod,
  type Plan,
  type Prisma,
  type SessionEndReason,
} from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

/**
 * Dữ liệu bán hàng tạo thẳng qua Prisma cho e2e khi chưa có API của Epic 2 (Story 1.10 TCCN 4).
 * Chỉ điền các cột bắt buộc; mật khẩu của khách là chuỗi giả (không đăng nhập bằng khách này).
 */
let sequence = 0;

function next(): number {
  sequence += 1;
  return sequence;
}

export interface CreateCustomerInput {
  ownerId: string;
  createdById?: string;
  deletedAt?: Date | null;
  /** Mặc định `KH9xxxxx` (không qua `customer_code_seq`). */
  code?: string;
  /** Mặc định `khach<n>`. */
  username?: string;
  /** Mặc định `Khách <n>`. */
  fullName?: string;
  phone?: string | null;
  email?: string | null;
  note?: string | null;
  /** null = chưa kích hoạt (mặc định). */
  expiresAt?: Date | null;
  firstActivatedAt?: Date | null;
  isTrial?: boolean;
  locked?: boolean;
  lockedReason?: string | null;
  lockedAt?: Date | null;
  currentPlanId?: string | null;
  maxDevices?: number;
  lastLoginAt?: Date | null;
  /** Lần cuối online (heartbeat). Mặc định null (chưa từng online). */
  lastSeenAt?: Date | null;
}

export async function createCustomer(
  prisma: PrismaService,
  { ownerId, createdById = ownerId, deletedAt = null, ...rest }: CreateCustomerInput,
): Promise<Customer> {
  const n = next();
  return prisma.customer.create({
    data: {
      code: `KH9${String(n).padStart(5, '0')}`,
      username: `khach${n}`,
      passwordHash: 'not-a-real-hash',
      fullName: `Khách ${n}`,
      createdById,
      ownerId,
      deletedAt,
      ...rest,
    },
  });
}

export interface CreatePlanInput {
  name?: string;
  description?: string | null;
  durationValue?: number;
  durationUnit?: DurationUnit;
  /** VND. */
  price?: number;
  maxDevices?: number;
  sortOrder?: number;
  isActive?: boolean;
  isDefaultRenewal?: boolean;
  deletedAt?: Date | null;
}

/** Tạo `Plan` hợp lệ (mặc định: 1 tháng, 100.000 ₫, đang bán, không mặc định, chưa xóa). */
export async function createPlan(
  prisma: PrismaService,
  input: CreatePlanInput = {},
): Promise<Plan> {
  const n = next();
  return prisma.plan.create({
    data: {
      name: `Gói ${n}`,
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 100_000,
      ...input,
    },
  });
}

export interface CreateDiscountCodeInput {
  /** Mặc định `E2E<n>` (chữ hoa như mã lưu qua API). */
  code?: string;
  type?: DiscountType;
  /** % (1–100) hoặc VND. */
  value?: number;
  startsAt?: Date | null;
  endsAt?: Date | null;
  maxUses?: number | null;
  usedCount?: number;
  planIds?: string[];
  isActive?: boolean;
  deletedAt?: Date | null;
}

/**
 * Tạo `DiscountCode` thẳng qua Prisma (mặc định: `E2E<n>`, PERCENT 10, không giới hạn ngày, lượt,
 * gói, đang bật, chưa xóa). Ghi đè được mọi cột, kể cả `usedCount` và `deletedAt`.
 */
export async function createDiscountCode(
  prisma: PrismaService,
  input: CreateDiscountCodeInput = {},
): Promise<DiscountCode> {
  const n = next();
  return prisma.discountCode.create({
    data: {
      code: `E2E${n}`,
      type: DiscountType.PERCENT,
      value: 10,
      ...input,
    },
  });
}

export interface CreateOrderInput {
  customerId: string;
  createdById: string;
  /** Gói của đơn (đơn chụp lại thời hạn, giá). Mặc định không có gói. */
  planId?: string | null;
  creditedToId?: string | null;
  status?: OrderStatus;
  paidAt?: Date | null;
  /** VND. Mặc định bằng `amountDue` khi đơn hoàn tất, null khi chưa. */
  amountReceived?: number | null;
  amountDue?: number;
  /** Mã giảm giá chốt trên đơn. Mặc định không có. */
  discountCodeId?: string | null;
  /** Số phiếu thu. Mặc định không có. */
  receiptNo?: string | null;
  /** Phương thức nhận tiền và người xác nhận (Story 2.9). Mặc định null. */
  paymentMethod?: PaymentMethod | null;
  confirmedById?: string | null;
  /** Hạn của khách trước / sau khi xác nhận (Story 2.9). Mặc định null. */
  prevExpiresAt?: Date | null;
  newExpiresAt?: Date | null;
  /** Ảnh chụp khách trước khi xác nhận, để void khôi phục (Story 2.11). Mặc định không có. */
  prevState?: Prisma.InputJsonValue;
  /** Thời điểm tạo đơn (Story 2.12). Mặc định là lúc ghi (`now()` của DB). */
  createdAt?: Date;
  /** Mặc định `NEW`. */
  type?: OrderType;
  /** VND. Mặc định `amountDue + discountAmount`. */
  listPrice?: number;
  /** VND. Mặc định 0. */
  discountAmount?: number;
  /** Khóa ảnh biên lai trong FileStorage. Mặc định không có. */
  receiptImageKey?: string | null;
  /** % hoa hồng chốt lúc xác nhận. Mặc định null. */
  commissionRate?: number | null;
  /** Người hủy, thời điểm hủy đơn chờ. Mặc định null. */
  cancelledById?: string | null;
  cancelledAt?: Date | null;
  /** Người, thời điểm và lý do hủy giao dịch (void). Mặc định null. */
  voidedById?: string | null;
  voidedAt?: Date | null;
  voidReason?: string | null;
}

export async function createOrder(
  prisma: PrismaService,
  {
    customerId,
    createdById,
    planId = null,
    creditedToId = null,
    status = OrderStatus.COMPLETED,
    paidAt = null,
    amountDue = 100_000,
    amountReceived = status === OrderStatus.COMPLETED ? amountDue : null,
    discountCodeId = null,
    receiptNo = null,
    paymentMethod = null,
    confirmedById = null,
    prevExpiresAt = null,
    newExpiresAt = null,
    prevState,
    createdAt,
    type = OrderType.NEW,
    discountAmount = 0,
    listPrice = amountDue + discountAmount,
    receiptImageKey = null,
    commissionRate = null,
    cancelledById = null,
    cancelledAt = null,
    voidedById = null,
    voidedAt = null,
    voidReason = null,
  }: CreateOrderInput,
): Promise<Order> {
  const n = next();
  return prisma.order.create({
    data: {
      transferCode: `E2E${String(n).padStart(6, '0')}`,
      customerId,
      type,
      planId,
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      listPrice,
      discountAmount,
      amountDue,
      amountReceived,
      paidAt,
      status,
      createdById,
      creditedToId,
      discountCodeId,
      receiptNo,
      paymentMethod,
      confirmedById,
      prevExpiresAt,
      newExpiresAt,
      prevState,
      createdAt,
      receiptImageKey,
      commissionRate,
      cancelledById,
      cancelledAt,
      voidedById,
      voidedAt,
      voidReason,
    },
  });
}

export interface CreateDeviceInput {
  customerId: string;
  /** null = máy đang dùng (mặc định). */
  revokedAt?: Date | null;
  /** Hệ điều hành client gửi lúc đăng nhập. Mặc định null. */
  os?: string | null;
}

/** Tạo `Device` của khách, fingerprint hex 64 ký tự khác nhau mỗi lần (unique theo khách). */
export async function createDevice(
  prisma: PrismaService,
  { customerId, revokedAt = null, os = null }: CreateDeviceInput,
): Promise<Device> {
  const n = next();
  return prisma.device.create({
    data: {
      customerId,
      fingerprintHash: n.toString(16).padStart(64, '0'),
      name: `Máy ${n}`,
      revokedAt,
      os,
    },
  });
}

export interface CreateClientSessionInput {
  customerId: string;
  deviceId: string;
  /** null = phiên đang mở (mặc định). */
  endedAt?: Date | null;
  endReason?: SessionEndReason | null;
  /** Thời điểm bắt đầu phiên. Mặc định là lúc ghi (`now()` của DB). */
  startedAt?: Date;
  /** Phiên bản app của phiên. Mặc định null. */
  appVersion?: string | null;
}

/**
 * Tạo `ClientSession` thẳng qua Prisma (phiên chỉ được tạo qua API từ Story 3.2). `tokenHash` là
 * chuỗi giả 64 ký tự, duy nhất theo số thứ tự.
 */
export async function createClientSession(
  prisma: PrismaService,
  {
    customerId,
    deviceId,
    endedAt = null,
    endReason = null,
    startedAt,
    appVersion = null,
  }: CreateClientSessionInput,
): Promise<ClientSession> {
  const n = next();
  return prisma.clientSession.create({
    data: {
      customerId,
      deviceId,
      // Số đệm trái, độ dài cố định: mỗi n một chuỗi riêng (đệm phải thì n=1 và n=10 trùng nhau).
      tokenHash: `session-${String(n).padStart(56, '0')}`,
      endedAt,
      endReason,
      startedAt,
      appVersion,
    },
  });
}
