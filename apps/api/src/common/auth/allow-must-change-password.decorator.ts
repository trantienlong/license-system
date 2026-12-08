import { SetMetadata } from '@nestjs/common';

export const ALLOW_MUST_CHANGE_PASSWORD_KEY = 'allowMustChangePassword';

/**
 * Route vẫn dùng được khi user đang bị buộc đổi mật khẩu (`mustChangePassword=true`), vì giao diện
 * cần nó để đổi mật khẩu (`/auth/me`, `/auth/change-password`). Gắn ở method hoặc class. Route
 * không có decorator này mà có `JwtAdminGuard` thì trả 403 `MUST_CHANGE_PASSWORD`.
 */
export const AllowMustChangePassword = () => SetMetadata(ALLOW_MUST_CHANGE_PASSWORD_KEY, true);
