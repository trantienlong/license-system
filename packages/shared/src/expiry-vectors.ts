import type { DurationUnit } from './enums';

/**
 * Một ca cộng thời hạn (PRD FR-46). Mọi mốc là chuỗi ISO UTC. Hạn mới luôn là 23:59:59 giờ VN
 * của ngày đích, tức `T16:59:59.000Z` theo UTC.
 */
export interface ExpiryTestVector {
  /** Tên ca, không trùng. */
  name: string;
  /** Hạn hiện tại của khách. `null` = chưa kích hoạt. */
  current: string | null;
  /** Thời điểm xác nhận gia hạn. */
  now: string;
  value: number;
  unit: DurationUnit;
  /** Hạn mới mong đợi. */
  expected: string;
}

/**
 * Bộ test vector dùng chung cho mọi cài đặt cộng hạn (`computeNewExpiry` ở backend, và hàm dayjs
 * tương đương ở web admin nếu sau này có). Giờ VN là UTC+7, không có giờ mùa hè.
 */
export const EXPIRY_TEST_VECTORS: readonly ExpiryTestVector[] = [
  // Ba ví dụ của PRD FR-46.
  {
    name: 'PRD FR-46: active until 10/01, +1 month on 08/01 -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'PRD FR-46: expired since 05/01, +1 month on 08/01 -> 08/02',
    current: '2027-01-05T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-08T16:59:59.000Z',
  },
  {
    name: 'PRD FR-46: 31/01/2027 +1 month -> 28/02/2027 (end of month)',
    current: '2027-01-31T16:59:59.000Z',
    now: '2027-01-20T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-28T16:59:59.000Z',
  },
  {
    name: 'PRD FR-46: 28/02/2027 +1 month -> 28/03/2027 (does not go back to the 31st)',
    current: '2027-02-28T16:59:59.000Z',
    now: '2027-02-20T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-03-28T16:59:59.000Z',
  },

  // Chưa kích hoạt: cộng từ hôm nay.
  {
    name: 'no expiry yet, +1 month on 08/01 -> 08/02',
    current: null,
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-08T16:59:59.000Z',
  },

  // Cuối tháng, năm nhuận.
  {
    name: '31/01/2028 +1 month -> 29/02/2028 (leap year)',
    current: '2028-01-31T16:59:59.000Z',
    now: '2028-01-20T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2028-02-29T16:59:59.000Z',
  },
  {
    name: '29/02/2028 +1 year -> 28/02/2029',
    current: '2028-02-29T16:59:59.000Z',
    now: '2028-02-20T03:00:00.000Z',
    value: 1,
    unit: 'YEAR',
    expected: '2029-02-28T16:59:59.000Z',
  },
  {
    name: '30/11/2026 +3 months -> 28/02/2027',
    current: '2026-11-30T16:59:59.000Z',
    now: '2026-11-20T03:00:00.000Z',
    value: 3,
    unit: 'MONTH',
    expected: '2027-02-28T16:59:59.000Z',
  },

  // Cộng N ngày, N năm.
  {
    name: 'active until 10/01, +30 days -> 09/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 30,
    unit: 'DAY',
    expected: '2027-02-09T16:59:59.000Z',
  },
  {
    name: 'no expiry yet, +7 days on 08/01 -> 15/01',
    current: null,
    now: '2027-01-08T03:00:00.000Z',
    value: 7,
    unit: 'DAY',
    expected: '2027-01-15T16:59:59.000Z',
  },
  {
    name: 'expired since 05/01, +1 day on 08/01 -> 09/01',
    current: '2027-01-05T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'DAY',
    expected: '2027-01-09T16:59:59.000Z',
  },
  {
    name: 'active until 10/01/2027, +1 year -> 10/01/2028',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'YEAR',
    expected: '2028-01-10T16:59:59.000Z',
  },
  {
    name: 'expired since 05/01/2027, +2 years on 08/01 -> 08/01/2029',
    current: '2027-01-05T16:59:59.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 2,
    unit: 'YEAR',
    expected: '2029-01-08T16:59:59.000Z',
  },

  // Ranh giới: hạn 10/01 23:59:59 VN. Trước 00:00 VN 11/01 vẫn ra 10/02, từ 00:00 VN 11/01 ra 11/02.
  {
    name: 'boundary: renew at 10/01 23:59:58 VN (still active) -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T16:59:58.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'boundary: renew 1 ms before expiry (still active) -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T16:59:58.999Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'boundary: renew exactly at expiry (expired, today is 10/01 VN) -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T16:59:59.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'boundary: renew 1 ms after expiry (today is 10/01 VN) -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T16:59:59.001Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'boundary: renew 1 ms before 11/01 00:00 VN -> 10/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T16:59:59.999Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-10T16:59:59.000Z',
  },
  {
    name: 'boundary: renew at 11/01 00:00:00 VN -> 11/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T17:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-11T16:59:59.000Z',
  },
  {
    name: 'boundary: renew 1 ms after 11/01 00:00 VN -> 11/02',
    current: '2027-01-10T16:59:59.000Z',
    now: '2027-01-10T17:00:00.001Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-11T16:59:59.000Z',
  },

  // Ngày VN khác ngày UTC.
  {
    name: 'VN date differs from UTC date: expired, renew at 07/01 18:00Z (08/01 01:00 VN) -> 08/02',
    current: '2027-01-05T16:59:59.000Z',
    now: '2027-01-07T18:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-08T16:59:59.000Z',
  },
  {
    name: 'VN date differs from UTC date: no expiry, renew at 07/01 18:00Z (08/01 01:00 VN) -> 08/02',
    current: null,
    now: '2027-01-07T18:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-08T16:59:59.000Z',
  },
  {
    name: 'VN date differs from UTC date: active until 10/01 18:00Z (11/01 01:00 VN) -> 11/02',
    current: '2027-01-10T18:00:00.000Z',
    now: '2027-01-08T03:00:00.000Z',
    value: 1,
    unit: 'MONTH',
    expected: '2027-02-11T16:59:59.000Z',
  },
];
