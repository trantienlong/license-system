/**
 * Thiết bị và phiên phần mềm của một khách trên web admin (Story 3.7, FR-24, FR-65, UX 3.5).
 * `GET /api/admin/customers/:id/devices` và `GET /api/admin/customers/:id/sessions` trả mảng (danh
 * sách ngắn theo khách), không phân trang. Thời gian là ISO 8601 (UTC).
 */

/** Một thiết bị của `GET /customers/:id/devices`: mọi máy, kể cả đã gỡ; máy đang dùng trước. */
export interface CustomerDeviceItem {
  id: string;
  /** Tên máy do phần mềm gửi khi đăng nhập. */
  name: string;
  os: string | null;
  /** Phiên bản phần mềm lần cuối thấy trên máy; null khi chưa biết. */
  appVersion: string | null;
  /** ISO 8601 (UTC). */
  firstSeenAt: string;
  /** ISO 8601 (UTC). */
  lastSeenAt: string;
  /** ISO 8601 (UTC); null = máy đang dùng. */
  revokedAt: string | null;
}

/** Một phiên đang mở của `GET /customers/:id/sessions` (phiên đã kết thúc không có ở đây). */
export interface CustomerSessionItem {
  id: string;
  deviceId: string;
  /** Tên máy của phiên. */
  deviceName: string;
  ip: string | null;
  appVersion: string | null;
  /** ISO 8601 (UTC). */
  startedAt: string;
  /** ISO 8601 (UTC). */
  lastHeartbeatAt: string;
}
