import {
  auditLogQuerySchema,
  type AuditActor,
  type AuditLogItem,
  type AuditLogQuery,
  type Paginated,
} from '@license-system/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from './http';

const AUDIT_LOGS_KEY = 'audit-logs';

/** `GET /audit-logs`. Query đi qua `auditLogQuerySchema` (cùng schema với API) trước khi gửi. */
export async function fetchAuditLogs(query: AuditLogQuery): Promise<Paginated<AuditLogItem>> {
  const { data } = await http.get<Paginated<AuditLogItem>>('/audit-logs', {
    params: auditLogQuerySchema.parse(query),
  });
  return data;
}

/** `GET /audit-logs/actors`: người đã có dòng trong nhật ký, cho ô lọc "Người thực hiện". */
export async function fetchAuditActors(): Promise<AuditActor[]> {
  const { data } = await http.get<AuditActor[]>('/audit-logs/actors');
  return data;
}

/** Một trang nhật ký. Đổi trang hoặc bộ lọc thì bảng giữ dữ liệu cũ tới khi có dữ liệu mới. */
export function useAuditLogs(query: AuditLogQuery) {
  return useQuery({
    queryKey: [AUDIT_LOGS_KEY, 'list', query],
    queryFn: () => fetchAuditLogs(query),
    placeholderData: keepPreviousData,
  });
}

export function useAuditActors() {
  return useQuery({
    queryKey: [AUDIT_LOGS_KEY, 'actors'],
    queryFn: fetchAuditActors,
  });
}
