import type { AdminMe } from '@license-system/shared';
import type { Request } from 'express';

/** Request đã qua `JwtAdminGuard`: `user` là người đang đăng nhập. */
export interface AdminRequest extends Request {
  user?: AdminMe;
}

/** Đúng năm trường của `AdminMe`, không lộ trường khác của bản ghi. */
export function toAdminMe(user: AdminMe): AdminMe {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  };
}
