import type { CustomerDeviceItem, CustomerSessionItem } from '@license-system/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CUSTOMERS_KEY } from './customers';
import { http } from './http';

/** `GET /customers/:id/devices` (Story 3.7): mọi thiết bị của khách, kể cả đã gỡ. */
export async function fetchCustomerDevices(customerId: string): Promise<CustomerDeviceItem[]> {
  const { data } = await http.get<CustomerDeviceItem[]>(`/customers/${customerId}/devices`);
  return data;
}

/** `GET /customers/:id/sessions` (Story 3.7): các phiên phần mềm đang mở của khách. */
export async function fetchCustomerSessions(customerId: string): Promise<CustomerSessionItem[]> {
  const { data } = await http.get<CustomerSessionItem[]>(`/customers/${customerId}/sessions`);
  return data;
}

export interface RevokeCustomerDeviceVariables {
  customerId: string;
  deviceId: string;
}

/** `DELETE /customers/:id/devices/:deviceId`: gỡ máy (đăng xuất phần mềm trên máy, trả một suất). */
export async function revokeCustomerDevice({
  customerId,
  deviceId,
}: RevokeCustomerDeviceVariables): Promise<void> {
  await http.delete(`/customers/${customerId}/devices/${deviceId}`);
}

export interface RevokeCustomerSessionVariables {
  customerId: string;
  sessionId: string;
}

/** `DELETE /customers/:id/sessions/:sessionId`: đá một phiên đang mở (thiết bị giữ nguyên). */
export async function revokeCustomerSession({
  customerId,
  sessionId,
}: RevokeCustomerSessionVariables): Promise<void> {
  await http.delete(`/customers/${customerId}/sessions/${sessionId}`);
}

/** Thiết bị của một khách (tab Thiết bị). */
export function useCustomerDevices(customerId: string) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'devices', customerId],
    queryFn: () => fetchCustomerDevices(customerId),
  });
}

/** Phiên đang mở của một khách (tab Phiên đăng nhập). */
export function useCustomerSessions(customerId: string) {
  return useQuery({
    queryKey: [CUSTOMERS_KEY, 'sessions', customerId],
    queryFn: () => fetchCustomerSessions(customerId),
  });
}

/**
 * Sau gỡ máy / đá phiên, tải lại mọi query khách: thiết bị, phiên, chi tiết (số máy đang dùng),
 * danh sách (cột Máy) và nhật ký.
 */
function useInvalidateCustomers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [CUSTOMERS_KEY] });
}

export function useRevokeCustomerDevice() {
  const invalidate = useInvalidateCustomers();
  return useMutation({ mutationFn: revokeCustomerDevice, onSuccess: invalidate });
}

export function useRevokeCustomerSession() {
  const invalidate = useInvalidateCustomers();
  return useMutation({ mutationFn: revokeCustomerSession, onSuccess: invalidate });
}
