import { ERROR_MESSAGES, type AdminRole } from '@license-system/shared';
import { Result } from 'antd';
import { Outlet } from 'react-router';
import { useMe } from '../hooks/use-me';

export interface RequireRoleProps {
  roles: readonly AdminRole[];
}

/** Route layout chặn theo vai trò. Sai vai trò thì hiện 403, không render trang. */
export function RequireRole({ roles }: RequireRoleProps) {
  const me = useMe();
  if (!me || !roles.includes(me.role)) {
    return <Result status="403" title="403" subTitle={ERROR_MESSAGES.FORBIDDEN} />;
  }
  return <Outlet />;
}
