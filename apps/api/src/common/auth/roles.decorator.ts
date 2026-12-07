import { SetMetadata } from '@nestjs/common';
import type { AdminRole } from '@license-system/shared';

export const ROLES_KEY = 'adminRoles';

/**
 * Vai trò được gọi route (cấp method ghi đè cấp class), bắt buộc ít nhất một vai trò.
 * Không có `@Roles` thì mọi user đã đăng nhập đều qua.
 */
export const Roles = (role: AdminRole, ...more: AdminRole[]) =>
  SetMetadata(ROLES_KEY, [role, ...more]);
