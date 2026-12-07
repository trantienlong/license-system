import { z } from 'zod';
import { AuditAction, AuditEntityType } from '../audit-actions';
import type { AdminRole } from '../enums';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` và là ngày có thật trên lịch (không nhận `2026-02-30`, `2026-13-01`). */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  // setUTCFullYear thay vì Date.UTC: Date.UTC đổi năm 0–99 thành 1900–1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const calendarDate = z
  .string()
  .refine(isCalendarDate, { error: 'Ngày không hợp lệ, cần dạng YYYY-MM-DD.' });

/**
 * Query của `GET /api/admin/audit-logs`, dùng chung cho bộ lọc trang Nhật ký. Số trang nhận chuỗi
 * (query string) rồi đổi sang số. `from`, `to` là ngày theo giờ VN, tính cả hai đầu. Khóa lạ bị bỏ.
 */
export const auditLogQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    actorId: z.uuid().optional(),
    action: z.enum(AuditAction).optional(),
    entityType: z.enum(AuditEntityType).optional(),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['to'],
    error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.',
  });
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

/** Danh sách có phân trang (architecture mục 7). */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Người thực hiện trong nhật ký (`GET /api/admin/audit-logs/actors`), kể cả user đã xóa mềm. */
export interface AuditActor {
  id: string;
  username: string;
  fullName: string;
}

/** Một dòng của `GET /api/admin/audit-logs`. */
export interface AuditLogItem {
  /** Khóa BigInt của bảng, trả dạng chuỗi. */
  id: string;
  /** ISO 8601 (UTC). */
  createdAt: string;
  actorId: string | null;
  actorRole: AdminRole | null;
  /** null khi không có người thực hiện (CLI, tác vụ nền) hoặc user đã bị xóa hẳn. */
  actor: AuditActor | null;
  /** Thường là một `AuditAction`; kiểu `string` để dòng cũ có mã đã bỏ vẫn đọc được. */
  action: string;
  /** Thường là một `AuditEntityType`; kiểu `string` vì cùng lý do với `action`. */
  entityType: string;
  entityId: string;
  customerId: string | null;
  /** JSON đã chuẩn hóa và che trường nhạy cảm; null khi không có. */
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
}
