import { AuditAction, DurationUnit } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { computeNewExpiry, endOfVnDay } from '../src/common/time/vnTime';
import { type AdminUser, AdminRole, type Plan } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer, createPlan } from './support/sales-data';

/*
 * Story 7.2 (TCCN 14, NFR-11, architecture 6.4): thao tác đồng thời trên một khách. Mỗi ca chạy 20
 * vòng, mỗi vòng một khách K mới (hạn còn 10 ngày) và đơn mới. Kết quả phải khớp một thứ tự chạy lần
 * lượt (tính bằng `computeNewExpiry` / `endOfVnDay`), không có 500 hay deadlock, và mỗi thao tác
 * thành công có đúng một dòng nhật ký.
 */

jest.setTimeout(120_000);

const ROUNDS = 20;
const DAY_MS = 86_400_000;
/** Giờ cố định (FakeClock không chạy): 10:00 giờ VN ngày 14/12/2026. */
const NOW = new Date('2026-12-14T03:00:00.000Z');
const CONFIRM_BODY = { amountReceived: 100_000, paymentMethod: 'BANK_TRANSFER' };
/** Hạn tùy chỉnh của ca đặt hạn: 23:59:59 giờ VN ngày này. */
const CUSTOM_EXPIRY_DATE = '2027-03-15';

interface Round {
  customerId: string;
  /** Hạn ban đầu của K: còn 10 ngày. */
  expiresAt: Date;
}

describe('Concurrent operations on one customer (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: AdminUser;
  let owner: AdminUser;
  let token: string;
  /** O1: 30 ngày; O2: 1 tháng. */
  let plan30Days: Plan;
  let planOneMonth: Plan;
  let ipCounter = 0;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    [admin, owner, plan30Days, planOneMonth] = await Promise.all([
      createAdminUser(prisma, { username: 'conc.admin', role: AdminRole.ADMIN }),
      createAdminUser(prisma, { username: 'conc.staff' }),
      createPlan(prisma, { name: 'Gói 30 ngày', durationValue: 30, durationUnit: 'DAY' }),
      createPlan(prisma, { name: 'Gói 1 tháng', durationValue: 1, durationUnit: 'MONTH' }),
    ]);
    token = app.get(AccessTokenService).sign(admin.id);
  });

  afterAll(async () => {
    await app.close();
  });

  function nextIp(): string {
    ipCounter += 1;
    return `100.70.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
  }

  const post = (url: string, body: object = {}) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', nextIp())
      .send(body);

  async function newRound(): Promise<Round> {
    const expiresAt = new Date(NOW.getTime() + 10 * DAY_MS);
    const customer = await createCustomer(prisma, {
      ownerId: owner.id,
      expiresAt,
      firstActivatedAt: new Date(NOW.getTime() - 20 * DAY_MS),
    });
    return { customerId: customer.id, expiresAt };
  }

  async function pendingOrder(round: Round, plan: Plan): Promise<string> {
    const res = await post('/api/admin/orders', { customerId: round.customerId, planId: plan.id });
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  }

  const confirm = (orderId: string) => post(`/api/admin/orders/${orderId}/confirm`, CONFIRM_BODY);

  const extend = (from: Date, plan: Plan) =>
    computeNewExpiry(from, NOW, plan.durationValue, plan.durationUnit as DurationUnit);

  async function expiryOf(round: Round): Promise<Date | null> {
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: round.customerId } });
    return customer.expiresAt;
  }

  const auditCount = (action: AuditAction, entityId: string) =>
    prisma.auditLog.count({ where: { action, entityId } });

  /** Không có 500 (hay lỗi khác ngoài 409) trong một vòng. */
  function statuses(...responses: Response[]): number[] {
    return responses.map((res) => res.status);
  }

  it('confirms two different orders in parallel: both complete, expiry as if run one after the other', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const round = await newRound();
      const [o1, o2] = await Promise.all([
        pendingOrder(round, plan30Days),
        pendingOrder(round, planOneMonth),
      ]);

      const [r1, r2] = await Promise.all([confirm(o1), confirm(o2)]);

      expect(statuses(r1, r2)).toEqual([200, 200]);
      const sequential = [
        extend(extend(round.expiresAt, plan30Days), planOneMonth),
        extend(extend(round.expiresAt, planOneMonth), plan30Days),
      ].map((date) => date.toISOString());
      expect(sequential).toContain((await expiryOf(round))?.toISOString());
      expect(await auditCount(AuditAction.ORDER_CONFIRM, o1)).toBe(1);
      expect(await auditCount(AuditAction.ORDER_CONFIRM, o2)).toBe(1);
    }
  });

  it('confirms the same order twice in parallel: one 200, the other 409', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const round = await newRound();
      const o1 = await pendingOrder(round, plan30Days);

      const results = await Promise.all([confirm(o1), confirm(o1)]);

      expect(statuses(...results).sort()).toEqual([200, 409]);
      expect((await expiryOf(round))?.toISOString()).toBe(
        extend(round.expiresAt, plan30Days).toISOString(),
      );
      expect(await auditCount(AuditAction.ORDER_CONFIRM, o1)).toBe(1);
    }
  });

  it('confirms an order while the ADMIN sets a custom expiry: both succeed, expiry of one order', async () => {
    const custom = endOfVnDay(CUSTOM_EXPIRY_DATE);
    for (let i = 0; i < ROUNDS; i++) {
      const round = await newRound();
      const o1 = await pendingOrder(round, plan30Days);

      const [confirmed, setExpiry] = await Promise.all([
        confirm(o1),
        post(`/api/admin/customers/${round.customerId}/set-expiry`, {
          expiryDate: CUSTOM_EXPIRY_DATE,
          reason: 'Thử đồng thời',
        }),
      ]);

      expect(statuses(confirmed, setExpiry)).toEqual([200, 200]);
      // Xác nhận trước rồi đặt hạn: hạn tùy chỉnh. Đặt hạn trước rồi xác nhận: cộng từ hạn tùy chỉnh.
      const sequential = [custom, extend(custom, plan30Days)].map((date) => date.toISOString());
      expect(sequential).toContain((await expiryOf(round))?.toISOString());
      expect(await auditCount(AuditAction.ORDER_CONFIRM, o1)).toBe(1);
      expect(await auditCount(AuditAction.CUSTOMER_SET_EXPIRY, round.customerId)).toBe(1);
    }
  });

  it('confirms an order while the ADMIN voids another completed order: expiry of one order', async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const round = await newRound();
      // Đơn hoàn tất V (mới nhất) rồi đơn chờ O.
      const voided = await pendingOrder(round, planOneMonth);
      expect((await confirm(voided)).status).toBe(200);
      const afterV = extend(round.expiresAt, planOneMonth);
      const o1 = await pendingOrder(round, plan30Days);

      const [confirmed, voidRes] = await Promise.all([
        confirm(o1),
        post(`/api/admin/orders/${voided}/void`, { reason: 'Thử đồng thời' }),
      ]);

      expect(confirmed.status).toBe(200);
      expect([200, 409]).toContain(voidRes.status);
      const final = (await expiryOf(round))?.toISOString();
      if (voidRes.status === 200) {
        // Void trước (khôi phục hạn trước V), rồi xác nhận O cộng từ hạn đó.
        expect(final).toBe(extend(round.expiresAt, plan30Days).toISOString());
      } else {
        // Xác nhận O trước: V không còn là đơn mới nhất, void bị 409.
        expect(final).toBe(extend(afterV, plan30Days).toISOString());
      }
      expect(await auditCount(AuditAction.ORDER_CONFIRM, o1)).toBe(1);
      expect(await auditCount(AuditAction.ORDER_VOID, voided)).toBe(voidRes.status === 200 ? 1 : 0);
    }
  });
});
