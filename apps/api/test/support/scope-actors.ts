import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../../src/common/auth/access-token.service';
import { type AdminUser, AdminRole } from '../../src/generated/prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createAdminUser } from './admin-users';

/** Gửi request đã đăng nhập bằng một actor: `asAdmin().get(url)`, `asStaff(a).patch(url).send(…)`. */
export interface ScopeClient {
  get(url: string): request.Test;
  post(url: string): request.Test;
  put(url: string): request.Test;
  patch(url: string): request.Test;
  delete(url: string): request.Test;
}

export interface ScopeActors {
  admin: AdminUser;
  staffA: AdminUser;
  staffB: AdminUser;
  asAdmin(): ScopeClient;
  asStaff(user: Pick<AdminUser, 'id'>): ScopeClient;
  /** Không có `Authorization` (chưa đăng nhập, Story 7.2); vẫn một IP riêng mỗi request. */
  asAnonymous(): ScopeClient;
}

let ipCounter = 0;

/**
 * IP riêng cho mỗi request (dải tài liệu 203.0.113.0/24, quay vòng 1 đến 254): ma trận lớn dần
 * không chạm giới hạn 300 request / phút / IP của throttler (app đặt `trust proxy` 1).
 */
function nextIp(): string {
  ipCounter = (ipCounter % 254) + 1;
  return `203.0.113.${ipCounter}`;
}

/**
 * Tạo một ADMIN và hai STAFF (A, B) đang hoạt động, không bị buộc đổi mật khẩu, rồi trả các hàm
 * gửi request theo vai trò. Token ký trực tiếp bằng `AccessTokenService` theo clock của app (không
 * qua đăng nhập), mỗi request một token mới.
 * Không dùng các actor làm đích của route ghi: reset mật khẩu bật `mustChangePassword`, sửa hay
 * xóa làm request sau của actor nhận 403 / 401.
 */
export async function createScopeActors(app: NestExpressApplication): Promise<ScopeActors> {
  const prisma = app.get(PrismaService);
  const tokens = app.get(AccessTokenService);
  const [admin, staffA, staffB] = await Promise.all([
    createAdminUser(prisma, {
      username: 'scope.admin',
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên phạm vi',
    }),
    createAdminUser(prisma, { username: 'scope.staff.a', fullName: 'Nhân viên A' }),
    createAdminUser(prisma, { username: 'scope.staff.b', fullName: 'Nhân viên B' }),
  ]);

  const as = (user: Pick<AdminUser, 'id'> | null): ScopeClient => {
    const send = (method: keyof ScopeClient) => (url: string) => {
      const req = request(app.getHttpServer())[method](url).set('X-Forwarded-For', nextIp());
      return user === null ? req : req.set('Authorization', `Bearer ${tokens.sign(user.id)}`);
    };
    return {
      get: send('get'),
      post: send('post'),
      put: send('put'),
      patch: send('patch'),
      delete: send('delete'),
    };
  };

  return {
    admin,
    staffA,
    staffB,
    asAdmin: () => as(admin),
    asStaff: as,
    asAnonymous: () => as(null),
  };
}
