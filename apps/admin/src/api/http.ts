import { ErrorCode, type AdminTokenResponse } from '@license-system/shared';
import axios, { type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../auth/auth-store';
import { apiErrorCode } from '../utils/api-error';
import { queryClient } from './query-client';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Không tự làm mới token khi request này nhận 401 (chính request refresh). */
    skipAuthRefresh?: boolean;
    /** Request đã được gửi lại một lần sau 401, không làm mới thêm lần nữa. */
    retried?: boolean;
  }
}

const LOGIN_PATH = '/auth/login';
/**
 * Endpoint auth công khai (không cần Bearer): 401 của chúng là kết quả thật, trả nguyên trạng.
 * Endpoint `/auth/*` cần Bearer (`/auth/me`, `/auth/change-password`) vẫn được làm mới và gửi lại.
 */
const PUBLIC_AUTH_PATHS: ReadonlySet<string> = new Set([
  LOGIN_PATH,
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/forgot-password/status',
  '/auth/reset-password',
]);

/** Axios instance duy nhất gọi API web admin. Component không gọi trực tiếp, đi qua `src/api/`. */
export const http = axios.create({ baseURL: '/api/admin' });

function requestPath(config: InternalAxiosRequestConfig): string {
  return (config.url ?? '').split('?')[0] ?? '';
}

/** Request tới endpoint auth công khai: 401 trả nguyên trạng, không làm mới token. */
function isPublicAuthRequest(config: InternalAxiosRequestConfig): boolean {
  return PUBLIC_AUTH_PATHS.has(requestPath(config));
}

function isLoginRequest(config: InternalAxiosRequestConfig): boolean {
  return requestPath(config) === LOGIN_PATH;
}

function bearer(token: string): string {
  return `Bearer ${token}`;
}

/** Server từ chối refresh token (401 / 403): phiên không còn dùng được. */
export function rejectsSession(err: unknown): boolean {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  return status === 401 || status === 403;
}

/** `ACCOUNT_DISABLED` khi lỗi là tài khoản bị khóa, để `/login` hiện lý do; còn lại `undefined`. */
export function sessionEndReason(err: unknown): ErrorCode | undefined {
  return apiErrorCode(err) === ErrorCode.ACCOUNT_DISABLED ? ErrorCode.ACCOUNT_DISABLED : undefined;
}

/** Kết thúc phiên phía trình duyệt: xóa token, người dùng và cache query. `RequireAuth` đưa về `/login`. */
export function endSession(reason?: ErrorCode): void {
  useAuthStore.getState().clear(reason);
  queryClient.clear();
}

/**
 * Người dùng chủ động đăng xuất: như `endSession`, nhưng `/login` không ghi nhớ trang đang mở
 * (`state.from`). `state.from` chỉ dành cho lúc bị chặn (phiên hết hạn, mở URL khi chưa đăng nhập).
 */
export function signOutSession(): void {
  useAuthStore.getState().signOut();
  queryClient.clear();
}

/**
 * Server báo phải đổi mật khẩu (403 `MUST_CHANGE_PASSWORD`, ví dụ vừa bị reset mật khẩu): bật cờ
 * của người dùng trong store, `RequireAuth` đưa sang `/change-password`.
 */
export function markMustChangePassword(): void {
  const { me, setMe } = useAuthStore.getState();
  if (me && !me.mustChangePassword) {
    setMe({ ...me, mustChangePassword: true });
  }
}

let refreshing: Promise<string> | null = null;

/**
 * Đổi refresh token (cookie HttpOnly) lấy access token mới. Nhiều lời gọi đồng thời dùng chung
 * một request.
 */
export function refreshAccessToken(): Promise<string> {
  refreshing ??= http
    .post<AdminTokenResponse>('/auth/refresh', undefined, { skipAuthRefresh: true })
    .then((res) => {
      const { accessToken } = res.data;
      // Phiên đã kết thúc trong lúc chờ (ví dụ vừa đăng xuất) thì không gắn lại token.
      if (useAuthStore.getState().status !== 'anonymous') {
        useAuthStore.getState().setAccessToken(accessToken);
      }
      return accessToken;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

http.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.set('Authorization', bearer(token));
  }
  return config;
});

http.interceptors.response.use(undefined, async (error: unknown) => {
  if (!axios.isAxiosError(error) || !error.config || !error.response) {
    throw error;
  }
  const { config, response } = error;

  if (
    response.status === 403 &&
    !isLoginRequest(config) &&
    apiErrorCode(error) === ErrorCode.ACCOUNT_DISABLED
  ) {
    endSession(ErrorCode.ACCOUNT_DISABLED);
    throw error;
  }

  if (response.status === 403 && apiErrorCode(error) === ErrorCode.MUST_CHANGE_PASSWORD) {
    markMustChangePassword();
    throw error;
  }

  if (
    response.status !== 401 ||
    config.skipAuthRefresh ||
    config.retried ||
    isPublicAuthRequest(config)
  ) {
    throw error;
  }

  const currentToken = useAuthStore.getState().accessToken;
  if (!currentToken) {
    throw error;
  }

  // Request được gửi bằng token cũ, token mới đã có: gửi lại ngay, không làm mới thêm.
  if (config.headers.get('Authorization') !== bearer(currentToken)) {
    return http.request({ ...config, retried: true });
  }

  try {
    await refreshAccessToken();
  } catch (refreshError) {
    if (rejectsSession(refreshError)) {
      endSession(sessionEndReason(refreshError));
    }
    // Lỗi tạm (5xx, mạng) thì giữ phiên: server cũng giữ cookie.
    throw refreshError;
  }
  return http.request({ ...config, retried: true });
});
