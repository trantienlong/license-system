import {
  type Customer,
  DurationUnit,
  type Order,
  OrderStatus,
  OrderType,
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
}

export async function createCustomer(
  prisma: PrismaService,
  { ownerId, createdById = ownerId, deletedAt = null }: CreateCustomerInput,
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
    },
  });
}

export interface CreateOrderInput {
  customerId: string;
  createdById: string;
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
