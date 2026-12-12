import type { DurationUnit } from '../enums';
import type { LicenseStatus } from '../license-status';

/**
 * Phản hồi của Client API cho các màn hình phần mềm (Story 3.6, architecture 7.2): Thông tin tài
 * khoản (UX 4.4), Đã hết hạn kèm QR gia hạn (UX 4.5), logo / liên hệ ở màn hình đăng nhập (UX 4.2).
 * Chỉ có kiểu; thứ tự khóa trong mỗi kiểu là thứ tự khóa của JSON trả về. Thời gian là chuỗi
 * ISO-8601 UTC (`toISOString()`), tiền là số nguyên VND.
 */

/** Người phụ trách của khách (`AdminUser.fullName`, `phone`, `zalo`): khách liên hệ khi cần hỗ trợ. */
export interface ClientSupportContact {
  name: string;
  phone: string | null;
  zalo: string | null;
}

/**
 * Trạng thái ở `GET /account`: tính như `status` của envelope (architecture 8.1) nhưng không xét
 * phiên bản app, nên không bao giờ là `UPDATE_REQUIRED`; `DEVICE_LIMIT`, `TRIAL_USED_ON_DEVICE` chỉ
 * có ở lỗi đăng nhập.
 */
export type ClientAccountStatus = Exclude<
  LicenseStatus,
  'UPDATE_REQUIRED' | 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE'
>;

/** Một lần gia hạn (đơn `COMPLETED`) trong `ClientAccount.renewals`. */
export interface ClientRenewalItem {
  /** Ngày thu tiền. */
  paidAt: string;
  /** Tên gói của đơn; null với đơn tự nhập thời hạn. */
  planName: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  /** Số đã thu (`amountReceived`), thiếu thì số phải trả (`amountDue`). */
  amount: number;
  /** Hạn mới sau đơn; null khi đơn không ghi. */
  newExpiresAt: string | null;
}

/** Số máy của khách: đang dùng (chưa thu hồi), tối đa, tên máy của phiên đang gọi. */
export interface ClientAccountDevices {
  used: number;
  max: number;
  currentName: string;
}

/** `GET /api/client/account` (FR-69, UX 4.4). */
export interface ClientAccount {
  fullName: string;
  code: string;
  username: string;
  /** Gói hiện tại; null khi chưa có gói. */
  planName: string | null;
  /**
   * Ngày kích hoạt đầu tiên (đơn trả phí đầu tiên được xác nhận); null khi chưa có, kể cả khách dùng
   * thử (có `expiresAt` nhưng chưa kích hoạt bằng đơn).
   */
  firstActivatedAt: string | null;
  /** Hạn dùng; null khi chưa kích hoạt (`PENDING_PAYMENT`). */
  expiresAt: string | null;
  /** Số ngày lịch còn lại theo giờ VN (0 = hết hạn hôm nay, âm = đã qua); null khi chưa kích hoạt. */
  daysLeft: number | null;
  status: ClientAccountStatus;
  devices: ClientAccountDevices;
  /** Tối đa 5 đơn hoàn tất mới nhất theo ngày thu tiền (giảm dần). */
  renewals: ClientRenewalItem[];
  support: ClientSupportContact;
}

/** Một gói đang bán trong `ClientRenewalInfo.plans`. */
export interface ClientRenewalPlan {
  id: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  /** VND. */
  price: number;
  maxDevices: number;
}

/** Ngân hàng nhận tiền gia hạn (Setting `bank`, không có BIN). */
export interface ClientBankInfo {
  bankName: string;
  accountNo: string;
  accountName: string;
}

/**
 * `GET /api/client/renewal-info` (FR-70, UX 4.5). Luôn 200 (Open question (a) của Story 3.6):
 * - `bank` null khi chưa cấu hình ngân hàng (BIN hoặc số tài khoản rỗng).
 * - `defaultPlanId`, `qrPngBase64`, `qrPayload` null khi chưa cấu hình ngân hàng hoặc không có gói
 *   mặc định khi gia hạn đang bán.
 * - `qrPayload` là chuỗi VietQR (EMVCo) của giá gói mặc định, nội dung `transferContent`;
 *   `qrPngBase64` là base64 thuần (không tiền tố `data:`) của ảnh PNG chứa `qrPayload`.
 */
export interface ClientRenewalInfo {
  /** Gói đang bán theo thứ tự sắp xếp của gói. */
  plans: ClientRenewalPlan[];
  bank: ClientBankInfo | null;
  /** `"GH " + mã khách`, ví dụ `GH KH000123`. */
  transferContent: string;
  defaultPlanId: string | null;
  qrPngBase64: string | null;
  qrPayload: string | null;
  support: ClientSupportContact;
}

/**
 * `GET /api/client/meta` (công khai, FR-130, UX 4.2): liên hệ và tên công ty như đã lưu ở Setting
 * `company`; `logoUrl` là đường dẫn tương đối `/api/client/logo`, null khi chưa có logo.
 */
export interface ClientMeta {
  supportPhone: string;
  supportZalo: string;
  companyName: string;
  logoUrl: string | null;
}
