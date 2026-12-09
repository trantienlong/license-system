import type { Response } from 'supertest';
import { REFRESH_COOKIE, REFRESH_COOKIE_PATH } from '../../src/modules/admin-auth/refresh-cookie';

export const LOGIN_URL = '/api/admin/auth/login';
export const REFRESH_URL = '/api/admin/auth/refresh';
export const LOGOUT_URL = '/api/admin/auth/logout';
export const ME_URL = '/api/admin/auth/me';
export const CHANGE_PASSWORD_URL = '/api/admin/auth/change-password';
export const FORGOT_PASSWORD_URL = '/api/admin/auth/forgot-password';
export const FORGOT_PASSWORD_STATUS_URL = '/api/admin/auth/forgot-password/status';
export const RESET_PASSWORD_URL = '/api/admin/auth/reset-password';

function setCookieHeaders(res: Response): string[] {
  const raw = res.headers['set-cookie'] as string[] | string | undefined;
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw : [raw];
}

/** Header `Set-Cookie` của cookie refresh, hoặc undefined nếu phản hồi không đặt cookie này. */
export function refreshSetCookie(res: Response): string | undefined {
  return setCookieHeaders(res).find((header) => header.startsWith(`${REFRESH_COOKIE}=`));
}

/** Giá trị refresh token trong `Set-Cookie` (ném lỗi nếu không có). */
export function refreshTokenFrom(res: Response): string {
  const header = refreshSetCookie(res);
  if (!header) {
    throw new Error('Phản hồi không đặt cookie refresh_token');
  }
  const value = header.slice(REFRESH_COOKIE.length + 1).split(';')[0];
  return decodeURIComponent(value);
}

/** Header `Cookie` gửi kèm request refresh / logout. */
export function refreshCookieHeader(token: string): string {
  return `${REFRESH_COOKIE}=${token}`;
}

/** Thuộc tính của một header `Set-Cookie`, khóa viết thường (giá trị cookie ở `value`). */
export function cookieAttributes(header: string): Record<string, string | true> {
  const [pair, ...attrs] = header.split(';').map((part) => part.trim());
  const result: Record<string, string | true> = { value: pair.slice(pair.indexOf('=') + 1) };
  for (const attr of attrs) {
    const eq = attr.indexOf('=');
    if (eq === -1) {
      result[attr.toLowerCase()] = true;
    } else {
      result[attr.slice(0, eq).toLowerCase()] = attr.slice(eq + 1);
    }
  }
  return result;
}

/** Phản hồi xóa cookie refresh: giá trị rỗng, hết hạn từ 1970, cùng `Path` và thuộc tính. */
export function expectRefreshCookieCleared(res: Response): void {
  const header = refreshSetCookie(res);
  expect(header).toBeDefined();
  const attrs = cookieAttributes(header!);
  expect(attrs).toMatchObject({
    value: '',
    path: REFRESH_COOKIE_PATH,
    expires: 'Thu, 01 Jan 1970 00:00:00 GMT',
    httponly: true,
    secure: true,
    samesite: 'Strict',
  });
}

/** Header và payload của JWT (không kiểm tra chữ ký). */
export function decodeJwt(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
} {
  const [header, payload] = token
    .split('.')
    .slice(0, 2)
    .map((part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as object);
  return {
    header: header as Record<string, unknown>,
    payload: payload as Record<string, unknown>,
  };
}
