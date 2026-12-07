import type { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE = 'refresh_token';
/** Trình duyệt chỉ gửi cookie tới các route auth (`/api` + `admin/auth`). */
export const REFRESH_COOKIE_PATH = '/api/admin/auth';

const DAY_MS = 86_400_000;

const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: REFRESH_COOKIE_PATH,
};

/** `Max-Age` = `ttlDays` ngày, cùng hạn với bản ghi `RefreshToken`. */
export function setRefreshCookie(res: Response, token: string, ttlDays: number): void {
  res.cookie(REFRESH_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: ttlDays * DAY_MS });
}

/** Xóa cookie: phải cùng `Path` thì trình duyệt mới xóa đúng cookie. */
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, COOKIE_OPTIONS);
}

/** Token trong cookie; chuỗi rỗng hoặc giá trị không phải chuỗi (cookie `j:` của cookie-parser) coi như không có. */
export function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
