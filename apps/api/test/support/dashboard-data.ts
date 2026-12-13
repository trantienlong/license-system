import type { CustomerCounts, DashboardCards } from '@license-system/shared';
import type { AdminUser, Customer } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { openClientSession } from './client-sessions';
import { createCustomer } from './sales-data';

/*
 * Dữ liệu TCCN 1 của Dashboard (Story 6.2) cho e2e: `warnDays` = 2 (người gọi đặt), giờ hiện tại
 * 10:00 ngày 10/12/2026 giờ VN (`DASHBOARD_NOW`).
 */

/** 10:00 ngày 10/12/2026 giờ VN. */
export const DASHBOARD_NOW = new Date('2026-12-10T03:00:00.000Z');

/** 23:59:59 giờ VN của ngày `YYYY-MM-DD` (16:59:59Z cùng ngày). */
export function endOfVnDay(date: string): Date {
  return new Date(`${date}T16:59:59.000Z`);
}

/** Bảy thẻ về khách (sáu thẻ của `counts` và "Đang online"). */
export type DashboardCustomerCards = Pick<
  DashboardCards,
  'totalCustomers' | 'active' | 'trial' | 'expiringSoon' | 'expired' | 'pendingPayment' | 'online'
>;

/** Số của TCCN 1 theo người gọi. */
export const TCCN1_CARDS: Readonly<Record<'staffA' | 'staffB' | 'admin', DashboardCustomerCards>> =
  {
    staffA: {
      totalCustomers: 6,
      active: 1,
      trial: 1,
      expiringSoon: 2,
      expired: 1,
      pendingPayment: 1,
      online: 1,
    },
    staffB: {
      totalCustomers: 2,
      active: 1,
      trial: 0,
      expiringSoon: 0,
      expired: 1,
      pendingPayment: 0,
      online: 1,
    },
    admin: {
      totalCustomers: 8,
      active: 2,
      trial: 1,
      expiringSoon: 2,
      expired: 2,
      pendingPayment: 1,
      online: 2,
    },
  };

/** Sáu thẻ đầu của Dashboard đọc từ `counts` của `GET /customers`. */
export function cardsFromCounts(counts: CustomerCounts): Omit<DashboardCustomerCards, 'online'> {
  return {
    totalCustomers: counts.ALL,
    active: counts.ACTIVE,
    trial: counts.TRIAL,
    expiringSoon: counts.EXPIRING_SOON,
    expired: counts.EXPIRED,
    pendingPayment: counts.PENDING_PAYMENT,
  };
}

/** Bảy thẻ về khách của một phản hồi Dashboard. */
export function customerCardsOf(cards: DashboardCards): DashboardCustomerCards {
  return {
    totalCustomers: cards.totalCustomers,
    active: cards.active,
    trial: cards.trial,
    expiringSoon: cards.expiringSoon,
    expired: cards.expired,
    pendingPayment: cards.pendingPayment,
    online: cards.online,
  };
}

export interface DashboardCustomers {
  k1: Customer;
  k2: Customer;
  k3: Customer;
  k4: Customer;
  k5: Customer;
  k6: Customer;
  k7: Customer;
  k8: Customer;
  /** Khách đã xóa mềm của A: sắp hết hạn, phiên mở heartbeat 1 phút trước. Không tính ở đâu. */
  kx: Customer;
}

/**
 * Khách và phiên của TCCN 1. A phụ trách K1 đang hoạt động (còn 30 ngày), K2 dùng thử còn 1 ngày, K3
 * trả phí còn 2 ngày, K4 hết hạn hôm qua, K5 chờ thanh toán, K6 bị khóa; B phụ trách K7 đang hoạt
 * động, K8 đã hết hạn. K1 có phiên mở heartbeat 5 phút trước; K3 có phiên mở heartbeat 15 phút trước
 * và một phiên đã kết thúc heartbeat 1 phút trước; K7 có phiên mở heartbeat 2 phút trước. Thêm KX
 * (đã xóa mềm, của A, sắp hết hạn, phiên mở heartbeat 1 phút trước).
 */
export async function createDashboardCustomers(
  prisma: PrismaService,
  staff: { staffA: Pick<AdminUser, 'id'>; staffB: Pick<AdminUser, 'id'> },
  now: Date = DASHBOARD_NOW,
): Promise<DashboardCustomers> {
  const a = staff.staffA.id;
  const b = staff.staffB.id;
  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000);
  const customer = (code: string, input: Omit<Parameters<typeof createCustomer>[1], 'code'>) =>
    createCustomer(prisma, { ...input, code, fullName: `Khách ${code}` });
  const [k1, k2, k3, k4, k5, k6, k7, k8, kx] = await Promise.all([
    customer('K1', { ownerId: a, expiresAt: endOfVnDay('2027-01-09') }),
    customer('K2', { ownerId: a, expiresAt: endOfVnDay('2026-12-11'), isTrial: true }),
    customer('K3', { ownerId: a, expiresAt: endOfVnDay('2026-12-12') }),
    customer('K4', { ownerId: a, expiresAt: endOfVnDay('2026-12-09') }),
    customer('K5', { ownerId: a }),
    customer('K6', {
      ownerId: a,
      expiresAt: endOfVnDay('2027-01-09'),
      locked: true,
      lockedReason: 'Thử',
      lockedAt: now,
    }),
    customer('K7', { ownerId: b, expiresAt: endOfVnDay('2027-01-09') }),
    customer('K8', { ownerId: b, expiresAt: endOfVnDay('2026-12-01') }),
    customer('KX', {
      ownerId: a,
      expiresAt: endOfVnDay('2026-12-11'),
      deletedAt: minutesAgo(60),
    }),
  ]);
  await openClientSession(prisma, { customerId: k1.id, lastHeartbeatAt: minutesAgo(5) });
  await openClientSession(prisma, { customerId: k3.id, lastHeartbeatAt: minutesAgo(15) });
  await openClientSession(prisma, {
    customerId: k3.id,
    lastHeartbeatAt: minutesAgo(1),
    endedAt: minutesAgo(1),
    endReason: 'LOGOUT',
  });
  await openClientSession(prisma, { customerId: k7.id, lastHeartbeatAt: minutesAgo(2) });
  await openClientSession(prisma, { customerId: kx.id, lastHeartbeatAt: minutesAgo(1) });
  return { k1, k2, k3, k4, k5, k6, k7, k8, kx };
}
