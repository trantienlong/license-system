import {
  type CustomerList,
  ERROR_MESSAGES,
  ErrorCode,
  type NotificationLoginSummary,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import type { AdminUser } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { setLicenseSettings } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';
import { type ScopeClient, type ScopeActors, createScopeActors } from './support/scope-actors';

/*
 * Story 5.3 TCCN 1: `GET /api/admin/notifications/login-summary` trên DB thật. File riêng để DB chỉ
 * có khách của file này (DB được làm sạch trước mỗi file), nên số của ADMIN xác định. Đồng hồ giả
 * đứng yên ở NOW, `warnDays` = 2.
 */

const URL = '/api/admin/notifications/login-summary';
const CUSTOMERS_URL = '/api/admin/customers';
/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
const DAY_MS = 86_400_000;

/** 23:59:59 giờ VN của ngày `day`/01/2027 (ngày 10 = còn 2 ngày, ngày 9 = còn 1 ngày). */
function endOfJanuary(day: number): Date {
  return new Date(`2027-01-${String(day).padStart(2, '0')}T16:59:59.000Z`);
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

describe('GET /api/admin/notifications/login-summary (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    await setLicenseSettings(prisma, { warnDays: 2 });

    const a = actors.staffA.id;
    await Promise.all([
      // Của A: trả phí còn 2 ngày, thử còn 1 ngày (cả hai sắp hết hạn).
      createCustomer(prisma, { ownerId: a, expiresAt: endOfJanuary(10) }),
      createCustomer(prisma, { ownerId: a, expiresAt: endOfJanuary(9), isTrial: true }),
      // Hết hạn 3 ngày trước (vừa hết hạn), 10 ngày trước (quá 7 ngày, không tính).
      createCustomer(prisma, { ownerId: a, expiresAt: daysAgo(3) }),
      createCustomer(prisma, { ownerId: a, expiresAt: daysAgo(10) }),
      // Bị khóa, hết hạn 1 ngày trước: không tính (Story 5.1 phương án a).
      createCustomer(prisma, { ownerId: a, expiresAt: daysAgo(1), locked: true }),
      // Đã xóa mềm, còn 1 ngày: ngoài phạm vi, không tính.
      createCustomer(prisma, { ownerId: a, expiresAt: endOfJanuary(9), deletedAt: daysAgo(1) }),
      // Của B: còn 1 ngày.
      createCustomer(prisma, { ownerId: actors.staffB.id, expiresAt: endOfJanuary(9) }),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  async function summaryOf(client: ScopeClient): Promise<NotificationLoginSummary> {
    const res = await client.get(URL).expect(200);
    return res.body as NotificationLoginSummary;
  }

  /** `counts.EXPIRING_SOON` của danh sách khách khi chính người đó gọi. */
  async function expiringSoonCountOf(client: ScopeClient): Promise<number> {
    const res = await client.get(CUSTOMERS_URL).expect(200);
    return (res.body as CustomerList).counts.EXPIRING_SOON;
  }

  it('counts the customers in each caller’s scope (TCCN 1)', async () => {
    const asA = actors.asStaff(actors.staffA);
    const asB = actors.asStaff(actors.staffB);
    const asAdmin = actors.asAdmin();

    expect(await summaryOf(asA)).toEqual({ expiringSoon: 2, expired: 1 });
    expect(await summaryOf(asB)).toEqual({ expiringSoon: 1, expired: 0 });
    expect(await summaryOf(asAdmin)).toEqual({ expiringSoon: 3, expired: 1 });
  });

  it('gives the same expiring-soon number as the quick filter of the customer list', async () => {
    for (const client of [
      actors.asStaff(actors.staffA),
      actors.asStaff(actors.staffB),
      actors.asAdmin(),
    ]) {
      expect((await summaryOf(client)).expiringSoon).toBe(await expiringSoonCountOf(client));
    }
  });

  it('writes no audit log', async () => {
    const before = await prisma.auditLog.count();
    await summaryOf(actors.asAdmin());
    expect(await prisma.auditLog.count()).toBe(before);
  });

  it('answers 401 without a token', async () => {
    await request(app.getHttpServer()).get(URL).expect(401);
  });

  it('answers 403 MUST_CHANGE_PASSWORD to a user who must change the password', async () => {
    const forced: AdminUser = await createAdminUser(prisma, {
      username: 'summary.forced',
      mustChangePassword: true,
    });
    const token = app.get(AccessTokenService).sign(forced.id);
    await request(app.getHttpServer())
      .get(URL)
      .set('Authorization', `Bearer ${token}`)
      .expect(403, {
        error: {
          code: ErrorCode.MUST_CHANGE_PASSWORD,
          message: ERROR_MESSAGES.MUST_CHANGE_PASSWORD,
          details: {},
        },
      });
  });
});
