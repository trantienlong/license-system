import { type ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AdminMe, AdminRole, ErrorCode } from '@license-system/shared';
import { AppException } from '../errors/app.exception';
import { ROLES_KEY, Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';

class OpenController {
  @Roles(AdminRole.ADMIN)
  adminOnly(): void {}

  anyone(): void {}

  // `@Roles()` không biên dịch được (xem test cuối); metadata rỗng chỉ có thể do cấu hình sai.
  @SetMetadata(ROLES_KEY, [])
  emptyList(): void {}
}

@Roles(AdminRole.STAFF)
class StaffController {
  inherited(): void {}

  @Roles(AdminRole.ADMIN)
  overridden(): void {}

  @SetMetadata(ROLES_KEY, [])
  emptyOverride(): void {}
}

const admin: AdminMe = {
  id: 'a',
  username: 'admin',
  fullName: 'Quản trị viên',
  role: AdminRole.ADMIN,
  mustChangePassword: false,
};
const staff: AdminMe = { ...admin, id: 's', username: 'an', role: AdminRole.STAFF };

function context(user: AdminMe | undefined, cls: object, handler: string): ExecutionContext {
  const prototype = (cls as { prototype: Record<string, unknown> }).prototype;
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => prototype[handler],
    getClass: () => cls,
  } as unknown as ExecutionContext;
}

function errorOf(fn: () => unknown): AppException {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }
  throw new Error('guard did not throw');
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('lets the listed role through', () => {
    expect(guard.canActivate(context(admin, OpenController, 'adminOnly'))).toBe(true);
  });

  it('rejects another role with 403 FORBIDDEN', () => {
    const err = errorOf(() => guard.canActivate(context(staff, OpenController, 'adminOnly')));
    expect(err.getStatus()).toBe(403);
    expect(err.code).toBe(ErrorCode.FORBIDDEN);
  });

  it('lets every signed-in role through a route without @Roles', () => {
    for (const user of [admin, staff]) {
      expect(guard.canActivate(context(user, OpenController, 'anyone'))).toBe(true);
    }
  });

  it('fails closed with 403 FORBIDDEN on an empty role list, even under class-level roles', () => {
    for (const user of [admin, staff]) {
      const err = errorOf(() => guard.canActivate(context(user, OpenController, 'emptyList')));
      expect(err.getStatus()).toBe(403);
      expect(err.code).toBe(ErrorCode.FORBIDDEN);
    }
    // `[]` ở method không mở rộng quyền mà `@Roles(STAFF)` ở class đã giới hạn.
    expect(
      errorOf(() => guard.canActivate(context(staff, StaffController, 'emptyOverride'))).code,
    ).toBe(ErrorCode.FORBIDDEN);
  });

  it('uses class-level roles, overridden by method-level roles', () => {
    expect(guard.canActivate(context(staff, StaffController, 'inherited'))).toBe(true);
    expect(
      errorOf(() => guard.canActivate(context(admin, StaffController, 'inherited'))).code,
    ).toBe(ErrorCode.FORBIDDEN);
    expect(guard.canActivate(context(admin, StaffController, 'overridden'))).toBe(true);
    expect(
      errorOf(() => guard.canActivate(context(staff, StaffController, 'overridden'))).code,
    ).toBe(ErrorCode.FORBIDDEN);
  });

  it('rejects a request without a user with 401 UNAUTHORIZED, even on an open route', () => {
    for (const handler of ['adminOnly', 'anyone']) {
      const err = errorOf(() => guard.canActivate(context(undefined, OpenController, handler)));
      expect(err.getStatus()).toBe(401);
      expect(err.code).toBe(ErrorCode.UNAUTHORIZED);
    }
  });

  it('requires at least one role at the type level', () => {
    // @ts-expect-error -- @Roles cần ít nhất một vai trò (pnpm typecheck kiểm tra dòng này).
    const decorator = Roles();
    expect(typeof decorator).toBe('function');
  });
});
