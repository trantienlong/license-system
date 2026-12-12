import type { OrderListItem } from '@license-system/shared';
import { ADMIN_ME, STAFF_ME } from './test-utils';

/** Khách của các đơn mẫu (cùng khách `MOT` của test trang chi tiết khách). */
export const ORDER_CUSTOMER = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  fullName: 'Nguyễn Văn Một',
};

const AN = { id: STAFF_ME.id, fullName: STAFF_ME.fullName };
const ADMIN = { id: ADMIN_ME.id, fullName: ADMIN_ME.fullName };

/** Một dòng đơn chờ (gói 1 tháng 500.000 ₫) của `ORDER_CUSTOMER`; ghi đè được mọi trường. */
export function orderItem(overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    id: '88888888-8888-4888-8888-888888888881',
    customerId: ORDER_CUSTOMER.id,
    transferCode: 'LIC0PEND1',
    type: 'RENEWAL',
    status: 'PENDING',
    planId: '55555555-5555-4555-8555-555555555555',
    durationValue: 1,
    durationUnit: 'MONTH',
    listPrice: 500_000,
    discountCodeId: null,
    discountAmount: 0,
    amountDue: 500_000,
    note: null,
    createdById: AN.id,
    // 11/12/2026 10:00 giờ VN.
    createdAt: '2026-12-11T03:00:00.000Z',
    cancelledById: null,
    cancelledAt: null,
    amountReceived: null,
    paymentMethod: null,
    paidAt: null,
    receiptNo: null,
    prevExpiresAt: null,
    newExpiresAt: null,
    confirmedById: null,
    creditedToId: null,
    commissionRate: null,
    voidedById: null,
    voidedAt: null,
    voidReason: null,
    customer: ORDER_CUSTOMER,
    planName: 'Gói 1 tháng',
    createdBy: AN,
    confirmedBy: null,
    hasReceiptImage: false,
    ...overrides,
  };
}

/** Đơn chờ thanh toán. */
export const PENDING_ORDER = orderItem();

/** Đơn hoàn tất có mã giảm giá và ảnh biên lai, Admin xác nhận. */
export const COMPLETED_ORDER = orderItem({
  id: '88888888-8888-4888-8888-888888888882',
  transferCode: 'LIC0DONE2',
  status: 'COMPLETED',
  discountCodeId: '99999999-9999-4999-8999-999999999999',
  discountAmount: 50_000,
  amountDue: 450_000,
  // 12/12/2026 10:00 giờ VN; thu lúc 11:30.
  createdAt: '2026-12-12T03:00:00.000Z',
  amountReceived: 450_000,
  paymentMethod: 'BANK_TRANSFER',
  paidAt: '2026-12-12T04:30:00.000Z',
  receiptNo: 'PT-202612-0001',
  // 03/01/2027 → 03/02/2027 (23:59:59 giờ VN).
  prevExpiresAt: '2027-01-03T16:59:59.000Z',
  newExpiresAt: '2027-02-03T16:59:59.000Z',
  confirmedById: ADMIN.id,
  confirmedBy: ADMIN,
  hasReceiptImage: true,
});

/** Đơn chờ đã hủy. */
export const CANCELLED_ORDER = orderItem({
  id: '88888888-8888-4888-8888-888888888883',
  transferCode: 'LIC0CANC3',
  status: 'CANCELLED',
  // 13/12/2026 10:00 giờ VN.
  createdAt: '2026-12-13T03:00:00.000Z',
  cancelledById: AN.id,
  cancelledAt: '2026-12-13T05:00:00.000Z',
});

/** Đơn đã hủy giao dịch (giữ số phiếu thu), khách chưa kích hoạt trước khi xác nhận. */
export const VOIDED_ORDER = orderItem({
  id: '88888888-8888-4888-8888-888888888884',
  transferCode: 'LIC0VOID4',
  type: 'NEW',
  status: 'VOIDED',
  planId: null,
  planName: null,
  durationValue: 15,
  durationUnit: 'DAY',
  listPrice: 120_000,
  amountDue: 120_000,
  // 14/12/2026 10:00 giờ VN; thu 14/12/2026 10:15.
  createdAt: '2026-12-14T03:00:00.000Z',
  amountReceived: 120_000,
  paymentMethod: 'CASH',
  paidAt: '2026-12-14T03:15:00.000Z',
  receiptNo: 'PT-202612-0002',
  prevExpiresAt: null,
  newExpiresAt: '2026-12-29T16:59:59.000Z',
  confirmedById: AN.id,
  confirmedBy: AN,
  voidedById: ADMIN.id,
  voidedAt: '2026-12-14T06:00:00.000Z',
  voidReason: 'Khách hoàn tiền',
});

/** Bốn đơn của tiêu chí Story 2.12 TCCN 1, mới nhất trước (như API trả). */
export const CUSTOMER_ORDERS: readonly OrderListItem[] = [
  VOIDED_ORDER,
  CANCELLED_ORDER,
  COMPLETED_ORDER,
  PENDING_ORDER,
];
