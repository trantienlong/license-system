import { AdminRole, type AdminMe, type ErrorCode } from '@license-system/shared';
import { render, type RenderResult } from '@testing-library/react';
import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { http } from './api/http';
import { queryClient } from './api/query-client';
import { AppProviders } from './app-providers';
import { useAuthStore } from './auth/auth-store';
import { resetFakeSockets } from './fake-socket';
import { AppRoutes } from './router';

export { fakeSockets, latestSocket } from './fake-socket';

export const ADMIN_ME: AdminMe = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'admin',
  fullName: 'Nguyễn Quản Trị',
  role: AdminRole.ADMIN,
  mustChangePassword: false,
};

export const STAFF_ME: AdminMe = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'an',
  fullName: 'Trần Văn An',
  role: AdminRole.STAFF,
  mustChangePassword: false,
};

export interface TestSession {
  me: AdminMe;
  accessToken?: string;
}

/** Render cả app (providers + router) ở `path`. Có `session` thì bắt đầu ở trạng thái đã đăng nhập. */
export function renderApp(path: string, session?: TestSession): RenderResult {
  if (session) {
    useAuthStore.getState().setSession(session.accessToken ?? 'token-1', session.me);
  }
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

/**
 * Phản hồi giả: HTTP status + body (+ header, khóa chữ thường), hoặc `'network'` cho lỗi mạng (không
 * có response).
 */
export type FakeReply =
  { status: number; data?: unknown; headers?: Readonly<Record<string, string>> } | 'network';
export type FakeHandler = (config: InternalAxiosRequestConfig) => FakeReply | Promise<FakeReply>;

export interface FakeApi {
  /** Mọi request adapter nhận được, theo thứ tự. */
  calls: InternalAxiosRequestConfig[];
  /** Các request có `url` này. */
  callsTo(url: string): InternalAxiosRequestConfig[];
}

/** Body lỗi chuẩn `{ error: { code, message, details } }`. */
export function apiError(status: number, code: ErrorCode, message = code): FakeReply {
  return { status, data: { error: { code, message, details: {} } } };
}

/** `Authorization` mà request đã gửi. */
export function authHeader(config: InternalAxiosRequestConfig): string | undefined {
  const value = AxiosHeaders.from(config.headers).get('Authorization');
  return typeof value === 'string' ? value : undefined;
}

/**
 * Thay adapter của `http` bằng adapter giả. Status ngoài 2xx thì reject `AxiosError` như adapter
 * thật (theo `validateStatus`).
 */
export function mockApi(handler: FakeHandler): FakeApi {
  const calls: InternalAxiosRequestConfig[] = [];
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config);
    const reply = await handler(config);
    if (reply === 'network') {
      throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {});
    }
    const response: AxiosResponse = {
      data: reply.data ?? '',
      status: reply.status,
      statusText: String(reply.status),
      headers: { ...reply.headers },
      config,
      request: {},
    };
    const ok = config.validateStatus
      ? config.validateStatus(reply.status)
      : reply.status >= 200 && reply.status < 300;
    if (ok) {
      return response;
    }
    throw new AxiosError(
      `Request failed with status code ${reply.status}`,
      reply.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      response,
    );
  };
  http.defaults.adapter = adapter;
  return {
    calls,
    callsTo: (url) => calls.filter((call) => call.url === url),
  };
}

/** Một file đã lưu qua `saveBlob` (link `<a download>` bị bấm). */
export interface SavedDownload {
  fileName: string;
  blob: Blob;
}

/**
 * Bắt các lượt lưu file của `saveBlob` (ví dụ Xuất Excel) mà không mở gì thật: trả mảng các file đã
 * lưu, theo thứ tự. Gỡ bằng `vi.restoreAllMocks()`.
 */
export function captureDownloads(): SavedDownload[] {
  const saved: SavedDownload[] = [];
  const blobs = new Map<string, Blob>();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const url = `blob:test/${blobs.size + 1}`;
    blobs.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const blob = blobs.get(this.href);
    if (blob) {
      saved.push({ fileName: this.download, blob });
    }
  });
  return saved;
}

/** Adapter mặc định khi test chưa gọi `mockApi`: báo lỗi rõ thay vì gửi request thật. */
const unexpectedAdapter: AxiosAdapter = (config) =>
  Promise.reject(new Error(`Request không mong đợi: ${config.method} ${config.url}`));

/**
 * Request của chuông thông báo (`/notifications*`), có mặt ở mọi trang trong `AdminLayout`. Test đếm
 * mọi request của trang thì bỏ qua các request này.
 */
export function isNotificationRequest(config: InternalAxiosRequestConfig): boolean {
  return (config.url ?? '').startsWith('/notifications');
}

/** Đưa store, cache query, adapter và socket giả về trạng thái ban đầu. `setup-tests.ts` gọi sau mỗi test. */
export function resetAppState(): void {
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  queryClient.clear();
  http.defaults.adapter = unexpectedAdapter;
  resetFakeSockets();
}
