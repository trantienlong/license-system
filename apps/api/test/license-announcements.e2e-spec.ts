import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type ClientLoginResponse,
  LICENSE_ANNOUNCEMENT_KEYS,
  LICENSE_PAYLOAD_KEYS,
  type LicenseAnnouncement,
  type LicenseCheckResponse,
  type LicenseEnvelope,
  type LicensePayloadV1,
} from '@license-system/shared';
import type { Announcement, Customer, Plan } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { PrismaService } from '../src/prisma/prisma.service';
import { type CreateAnnouncementInput, createAnnouncement } from './support/announcements';
import {
  clientLicenseCall,
  clientLogin,
  createLoginCustomer,
  openClientSession,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import { type CreateCustomerInput, createPlan } from './support/sales-data';
import { type ScopeActors, createScopeActors } from './support/scope-actors';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** 12/12/2026 12:00 giờ VN. Đồng hồ của app đứng yên ở mốc này trừ khi test tự tua. */
const NOW = new Date('2026-12-12T05:00:00.000Z');

type Mode = 'check' | 'heartbeat';

interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

/** `startsAt` cách `NOW` `minutes` phút (âm: trong quá khứ). */
function at(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * MINUTE);
}

/** Phần tử envelope mong đợi của một dòng thông báo. */
function entry(row: Announcement): LicenseAnnouncement {
  return { id: row.id, title: row.title, content: row.content, level: row.level };
}

describe('Announcements in license envelopes (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let publicKeys: Record<string, string>;
  let planG: Plan;
  let planOther: Plan;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const { kid, publicKey } = app.get(LicenseSigner).publicKey();
    publicKeys = { [kid]: publicKey };
    await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD', heartbeatIntervalMinutes: 5 });
    planG = await createPlan(prisma, { name: 'Gói G' });
    planOther = await createPlan(prisma, { name: 'Gói khác' });
  });

  // Mỗi test tự tạo thông báo (DB chỉ reset theo file), đồng hồ ở NOW.
  beforeEach(async () => {
    clock.advance(NOW.getTime() - clock.now().getTime());
    await prisma.announcement.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  const announce = (input: CreateAnnouncementInput) => createAnnouncement(prisma, input);

  /** Khách đăng nhập được, còn hạn 10 ngày, nhiều máy để đăng nhập nhiều lần không gặp giới hạn. */
  function newCustomer(
    input: Partial<CreateCustomerInput> & { ownerId: string },
  ): Promise<Customer> {
    return createLoginCustomer(prisma, {
      expiresAt: new Date(NOW.getTime() + 10 * DAY),
      maxDevices: 10,
      ...input,
    });
  }

  /** Envelope xác minh được bằng khóa công khai của app, khóa đúng thứ tự; trả `announcements`. */
  function announcementsOf(envelope: LicenseEnvelope): LicenseAnnouncement[] {
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    const payload = decodeLicense<LicensePayloadV1>(envelope);
    expect(Object.keys(payload)).toEqual([...LICENSE_PAYLOAD_KEYS]);
    for (const item of payload.announcements) {
      expect(Object.keys(item)).toEqual([...LICENSE_ANNOUNCEMENT_KEYS]);
    }
    return payload.announcements;
  }

  /** Mở phiên cho khách rồi gọi check hoặc heartbeat; trả `announcements` của envelope. */
  async function call(customer: Customer, mode: Mode): Promise<LicenseAnnouncement[]> {
    const opened = await openClientSession(prisma, { customerId: customer.id });
    const res = await clientLicenseCall(app, mode, opened);
    expect(res.status).toBe(200);
    return announcementsOf((res.body as LicenseCheckResponse).envelope);
  }

  /** Đăng nhập thành công; trả `announcements` của envelope. */
  async function login(customer: Customer): Promise<LicenseAnnouncement[]> {
    const res = await clientLogin(app, { username: customer.username });
    expect(res.status).toBe(200);
    return announcementsOf((res.body as ClientLoginResponse).envelope);
  }

  /** check, heartbeat và login trả cùng danh sách; trả danh sách đó. */
  async function everyEnvelope(customer: Customer): Promise<LicenseAnnouncement[]> {
    const checked = await call(customer, 'check');
    expect(await call(customer, 'heartbeat')).toEqual(checked);
    expect(await login(customer)).toEqual(checked);
    return checked;
  }

  describe('matching announcements (TCCN 3)', () => {
    it('gives K1 ALL, PLAN G, OWNER A and K2 ALL, OWNER B, by startsAt, in check, heartbeat and login', async () => {
      // Tạo theo thứ tự khác thứ tự `startsAt` để kiểm cách sắp.
      const ownerB = await announce({
        createdById: actors.staffB.id,
        target: 'OWNER',
        startsAt: at(-10),
        title: 'Của B',
      });
      const ownerA = await announce({
        createdById: actors.staffA.id,
        target: 'OWNER',
        startsAt: at(-20),
        level: 'WARNING',
        title: 'Của A',
        content: 'Liên hệ Zalo 0900 000 001.\nGiờ làm việc 8:00–17:00.',
      });
      const byPlan = await announce({
        createdById: actors.admin.id,
        target: 'PLAN',
        planId: planG.id,
        startsAt: at(-30),
        title: 'Gói G',
      });
      const all = await announce({
        createdById: actors.admin.id,
        target: 'ALL',
        startsAt: at(-40),
        title: 'Mọi khách',
        content: 'Dòng 1\nDòng 2',
      });
      // Không khớp K1, K2: OWNER của Admin, PLAN của gói khác mà không ai dùng.
      await announce({ createdById: actors.admin.id, target: 'OWNER', startsAt: at(-50) });
      const k1 = await newCustomer({ ownerId: actors.staffA.id, currentPlanId: planG.id });
      const k2 = await newCustomer({ ownerId: actors.staffB.id, currentPlanId: planOther.id });

      expect(await everyEnvelope(k1)).toEqual([entry(all), entry(byPlan), entry(ownerA)]);
      expect(await everyEnvelope(k2)).toEqual([entry(all), entry(ownerB)]);
      expect((await call(k1, 'check'))[2]).toEqual({
        id: ownerA.id,
        title: 'Của A',
        content: 'Liên hệ Zalo 0900 000 001.\nGiờ làm việc 8:00–17:00.',
        level: 'WARNING',
      });
    });

    it('orders by createdAt then id when startsAt ties, and sends an empty list when none match', async () => {
      const k1 = await newCustomer({ ownerId: actors.staffA.id, currentPlanId: null });
      expect(await call(k1, 'check')).toEqual([]);

      const later = await announce({
        createdById: actors.admin.id,
        startsAt: at(-5),
        createdAt: new Date('2026-12-02T00:00:00.000Z'),
      });
      const earlier = await announce({
        createdById: actors.admin.id,
        startsAt: at(-5),
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      });
      // Khách không có gói: thông báo PLAN không đến.
      await announce({ createdById: actors.admin.id, target: 'PLAN', planId: planG.id });

      expect(await call(k1, 'check')).toEqual([entry(earlier), entry(later)]);
    });

    it('carries the announcements whatever the customer status', async () => {
      const all = await announce({ createdById: actors.admin.id });
      const expired = await newCustomer({
        ownerId: actors.staffA.id,
        expiresAt: new Date(NOW.getTime() - DAY),
      });
      const pending = await newCustomer({ ownerId: actors.staffA.id, expiresAt: null });

      for (const customer of [expired, pending]) {
        const opened = await openClientSession(prisma, { customerId: customer.id });
        const res = await clientLicenseCall(app, 'check', opened);
        expect(res.status).toBe(200);
        const envelope = (res.body as LicenseCheckResponse).envelope;
        expect(decodeLicense<LicensePayloadV1>(envelope).status).toMatch(
          /^(EXPIRED|PENDING_PAYMENT)$/,
        );
        expect(announcementsOf(envelope)).toEqual([entry(all)]);
      }
    });
  });

  describe('announcements out of effect (TCCN 4)', () => {
    it('leaves out off, future, ended, ended-now and deleted ALL announcements; turning one on brings it back', async () => {
      const off = await announce({ createdById: actors.admin.id, isActive: false });
      await announce({ createdById: actors.admin.id, startsAt: at(1) });
      await announce({ createdById: actors.admin.id, endsAt: at(-1) });
      await announce({ createdById: actors.admin.id, endsAt: NOW });
      await announce({ createdById: actors.admin.id, deletedAt: at(-1) });
      // Biên còn hiệu lực: bắt đầu đúng `now`, kết thúc sau `now` 1 ms.
      const startsNow = await announce({ createdById: actors.admin.id, startsAt: NOW });
      const endsSoon = await announce({
        createdById: actors.admin.id,
        startsAt: at(-60),
        endsAt: new Date(NOW.getTime() + 1),
      });
      const customer = await newCustomer({ ownerId: actors.staffA.id, currentPlanId: planG.id });

      expect(await everyEnvelope(customer)).toEqual([entry(endsSoon), entry(startsNow)]);

      const res = await actors.asAdmin().patch(`/api/admin/announcements/${off.id}`).send({
        isActive: true,
      });
      expect(res.status).toBe(200);

      expect(await call(customer, 'check')).toEqual([
        entry(off),
        entry(endsSoon),
        entry(startsNow),
      ]);
    });

    it('drops an announcement once the clock passes its end', async () => {
      const ending = await announce({ createdById: actors.admin.id, endsAt: at(5) });
      const customer = await newCustomer({ ownerId: actors.staffA.id });

      expect(await call(customer, 'check')).toEqual([entry(ending)]);
      clock.advance(5 * MINUTE);
      expect(await call(customer, 'check')).toEqual([]);
    });
  });

  it('follows the current owner after a transfer', async () => {
    const ownerA = await announce({ createdById: actors.staffA.id, target: 'OWNER' });
    const ownerB = await announce({ createdById: actors.staffB.id, target: 'OWNER' });
    const k1 = await newCustomer({ ownerId: actors.staffA.id, currentPlanId: planG.id });
    expect(await call(k1, 'check')).toEqual([entry(ownerA)]);

    await prisma.customer.update({ where: { id: k1.id }, data: { ownerId: actors.staffB.id } });

    expect(await call(k1, 'check')).toEqual([entry(ownerB)]);
    expect(await call(k1, 'heartbeat')).toEqual([entry(ownerB)]);
  });

  it('carries the same announcements in the envelope of a 403 LOCKED login', async () => {
    // `createdAt` ghi rõ: hai lần tạo liền nhau có thể trùng mili giây, khi đó thứ tự theo `id` ngẫu nhiên.
    const all = await announce({
      createdById: actors.admin.id,
      content: 'Bảo trì\ntối nay',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const ownerA = await announce({
      createdById: actors.staffA.id,
      target: 'OWNER',
      createdAt: new Date('2026-12-02T00:00:00.000Z'),
    });
    const locked = await newCustomer({
      ownerId: actors.staffA.id,
      locked: true,
      lockedReason: 'Nợ tiền',
      lockedAt: at(-60),
    });

    const res = await clientLogin(app, { username: locked.username });

    expect(res.status).toBe(403);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe('LOCKED');
    const envelope = body.error.details.envelope as LicenseEnvelope;
    expect(decodeLicense<LicensePayloadV1>(envelope).status).toBe('LOCKED');
    expect(announcementsOf(envelope)).toEqual([entry(all), entry(ownerA)]);
    expect(await call(locked, 'check')).toEqual([entry(all), entry(ownerA)]);
  });
});
