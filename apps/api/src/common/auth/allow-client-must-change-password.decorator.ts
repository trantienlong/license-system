import { SetMetadata } from '@nestjs/common';

export const ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY = 'allowClientMustChangePassword';

/**
 * Route Client API vẫn dùng được khi khách đang bị buộc đổi mật khẩu (`mustChangePassword=true`),
 * vì phần mềm cần nó để đổi mật khẩu hoặc thoát (`POST /auth/change-password`, `POST /auth/logout`;
 * Story 3.6, architecture 8.5). Gắn ở method hoặc class. Route không có decorator này mà có
 * `ClientSessionGuard` thì trả 403 `MUST_CHANGE_PASSWORD`. Riêng của Client API: không dùng chung
 * khóa với `@AllowMustChangePassword()` của web admin, để route của bên này không mở chặn của bên kia.
 */
export const AllowClientMustChangePassword = () =>
  SetMetadata(ALLOW_CLIENT_MUST_CHANGE_PASSWORD_KEY, true);
