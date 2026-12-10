import {
  type Customer,
  type DiscountCode,
  DiscountType,
  DurationUnit,
  type Order,
  OrderStatus,
  OrderType,
  type Plan,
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
  /** null = chưa kích hoạt (mặc định). */
  expiresAt?: Date | null;
  isTrial?: boolean;
  locked?: boolean;
  currentPlanId?: string | null;
  maxDevices?: number;
  lastLoginAt?: Date | null;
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
  }: CreateOrderInput,
): Promise<Order> {
  const n = next();
  return prisma.order.create({
    data: {
      transferCode: `E2E${String(n).padStart(6, '0')}`,
      customerId,
      type: OrderType.NEW,
      planId,
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      listPrice: amountDue,
      amountDue,
      amountReceived,
      paidAt,
      status,
      createdById,
      creditedToId,
    },
  });
}
