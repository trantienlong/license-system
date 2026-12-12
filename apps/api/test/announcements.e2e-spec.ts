import { randomUUID } from 'node:crypto';
import {
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
  ANNOUNCEMENT_TARGET_MESSAGE,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE,
  type AnnouncementItem,
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  ERROR_MESSAGES,
  type Paginated,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Announcement, Plan } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAnnouncement } from './support/announcements';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

const URL = '/api/admin/announcements';
const MINUTE = 60_000;
/** 12/12/2026 12:00 giờ VN. Đồng hồ đứng yên trừ khi test tự tua. */
const NOW = new Date('2026-12-12T05:00:00.000Z');
/** 13/12/2026 08:00 và 20/12/2026 23:59 giờ VN, gửi kèm múi giờ VN như form. */
const STARTS_VN = '2026-12-13T08:00:00+07:00';
const STARTS_UTC = '2026-12-13T01:00:00.000Z';
const ENDS_VN = '2026-12-20T23:59:00+07:00';
const ENDS_UTC = '2026-12-20T16:59:00.000Z';
const MULTILINE = 'Tối nay 22:00 bảo trì máy chủ.\nDự kiến 30 phút.\n\n- Lưu dự án trước giờ đó.';

function apiError(code: keyof typeof ERROR_MESSAGES) {
  return { error: { code, message: ERROR_MESSAGES[code], details: {} } };
}

function validationError(field: string, message: string) {
  return {
    error: {
      code: 'VALIDATION_ERROR',
      message: ERROR_MESSAGES.VALIDATION_ERROR,
      details: { fields: [{ field, message }] },
    },
  };
}

describe('/api/admin/announcements (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let plan: Plan;
  let deletedPlan: Plan;

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  // Mỗi test bắt đầu với bảng thông báo, gói và nhật ký trống, đồng hồ ở NOW (DB chỉ reset theo file).
  beforeEach(async () => {
    clock.advance(NOW.getTime() - clock.now().getTime());
    await prisma.announcement.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.plan.deleteMany();
    plan = await createPlan(prisma, { name: 'Gói G' });
    deletedPlan = await createPlan(prisma, { name: 'Gói đã xóa', deletedAt: NOW });
  });

  afterAll(async () => {
    await app.close();
  });

  const admin = (): ScopeClient => actors.asAdmin();
  const staffA = (): ScopeClient => actors.asStaff(actors.staffA);
  const staffB = (): ScopeClient => actors.asStaff(actors.staffB);

  /** Mọi dòng `Announcement`, kể cả đã xóa mềm, theo `id`. */
  const rows = (): Promise<Announcement[]> =>
    prisma.announcement.findMany({ orderBy: { id: 'asc' } });

  /** Nhật ký thông báo trong DB, cũ trước. */
  const audits = () =>
    prisma.auditLog.findMany({
      where: { entityType: AuditEntityType.ANNOUNCEMENT },
      orderBy: { id: 'asc' },
    });

  async function list(client: ScopeClient): Promise<AnnouncementItem[]> {
    const res = await client.get(URL);
    expect(res.status).toBe(200);
    return res.body as AnnouncementItem[];
  }

  async function create(body: object): Promise<AnnouncementItem> {
    const res = await admin().post(URL).send(body);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: expect.anything(),
    });
    return res.body as AnnouncementItem;
  }

  describe('CRUD as ADMIN (TCCN 1, 6)', () => {
    it('creates ALL, PLAN and OWNER, lists them with every field, newest first, one audit each', async () => {
      const all = await create({
        title: '  Bảo trì máy chủ ',
        content: `\n${MULTILINE}  \n`,
        level: 'INFO',
        target: 'ALL',
        createdById: actors.staffA.id,
      });
      clock.advance(MINUTE);
      const byPlan = await create({
        title: 'Ưu đãi gói G',
        content: 'Gia hạn hôm nay giảm 10%.',
        level: 'WARNING',
        target: 'PLAN',
        planId: plan.id.toUpperCase(),
        startsAt: STARTS_VN,
        endsAt: ENDS_VN,
        isActive: false,
      });
      clock.advance(MINUTE);
      const owner = await create({
        title: 'Khách của tôi',
        content: 'Liên hệ Zalo 0900 000 000.',
        level: 'INFO',
        target: 'OWNER',
        planId: plan.id,
      });

      const adminName = actors.admin.fullName;
      expect(all).toStrictEqual({
        id: expect.any(String) as string,
        title: 'Bảo trì máy chủ',
        content: MULTILINE,
        level: 'INFO',
        target: 'ALL',
        planId: null,
        planName: null,
        createdById: actors.admin.id,
        createdByName: adminName,
        startsAt: NOW.toISOString(),
        endsAt: null,
        isActive: true,
        // `createdAt` / `updatedAt` theo giờ của DB / Prisma, không theo `CLOCK`.
        createdAt: expect.any(String) as string,
        updatedAt: expect.any(String) as string,
      });
      expect(byPlan).toMatchObject({
        level: 'WARNING',
        target: 'PLAN',
        planId: plan.id,
        planName: 'Gói G',
        createdById: actors.admin.id,
        startsAt: STARTS_UTC,
        endsAt: ENDS_UTC,
        isActive: false,
      });
      expect(owner).toMatchObject({ target: 'OWNER', planId: null, planName: null });

      expect(await list(admin())).toEqual([owner, byPlan, all]);
      const stored = await prisma.announcement.findUniqueOrThrow({ where: { id: all.id } });
      expect(stored.content).toBe(MULTILINE);
      expect(stored.deletedAt).toBeNull();

      const logs = await audits();
      expect(logs.map((log) => [log.action, log.entityId, log.actorId])).toEqual([
        [AuditAction.ANNOUNCEMENT_CREATE, all.id, actors.admin.id],
        [AuditAction.ANNOUNCEMENT_CREATE, byPlan.id, actors.admin.id],
        [AuditAction.ANNOUNCEMENT_CREATE, owner.id, actors.admin.id],
      ]);
      expect(logs[1]!.after).toEqual(byPlan);
      expect(logs[1]!.before).toBeNull();

      // Trang Nhật ký lọc được theo loại đối tượng mới.
      const res = await admin().get(
        `/api/admin/audit-logs?entityType=${AuditEntityType.ANNOUNCEMENT}&pageSize=100`,
      );
      expect(res.status).toBe(200);
      const items = (res.body as Paginated<AuditLogItem>).items;
      expect(items.map((item) => item.entityType)).toEqual([
        'Announcement',
        'Announcement',
        'Announcement',
      ]);
    });

    it('edits the content, turns it off and on, deletes it; one audit per change', async () => {
      const item = await create({
        title: 'Mẫu mới',
        content: 'Một dòng',
        level: 'INFO',
        target: 'ALL',
      });

      clock.advance(MINUTE);
      const edited = await admin().patch(`${URL}/${item.id}`).send({ content: MULTILINE });
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ id: item.id, content: MULTILINE });

      const off = await admin().patch(`${URL}/${item.id}`).send({ isActive: false });
      expect(off.status).toBe(200);
      expect((off.body as AnnouncementItem).isActive).toBe(false);
      const on = await admin().patch(`${URL}/${item.id}`).send({ isActive: true });
      expect(on.status).toBe(200);

      // Không đổi gì: 200, không ghi, không nhật ký.
      const before = await rows();
      const same = await admin()
        .patch(`${URL}/${item.id}`)
        .send({ content: ` ${MULTILINE} `, isActive: true, target: 'ALL', planId: plan.id });
      expect(same.status).toBe(200);
      expect(await rows()).toEqual(before);

      const get = await admin().get(`${URL}/${item.id}`);
      expect(get.status).toBe(200);
      expect(get.body).toEqual(on.body);

      clock.advance(MINUTE);
      const removed = await admin().delete(`${URL}/${item.id}`);
      expect(removed.status).toBe(204);
      const deletedAt = new Date(NOW.getTime() + 2 * MINUTE);
      expect(
        (await prisma.announcement.findUniqueOrThrow({ where: { id: item.id } })).deletedAt,
      ).toEqual(deletedAt);
      expect(await list(admin())).toEqual([]);
      for (const res of [
        await admin().get(`${URL}/${item.id}`),
        await admin().patch(`${URL}/${item.id}`).send({ isActive: false }),
        await admin().delete(`${URL}/${item.id}`),
      ]) {
        expect({ status: res.status, body: res.body as unknown }).toEqual({
          status: 404,
          body: apiError('NOT_FOUND'),
        });
      }

      const logs = await audits();
      expect(logs.map((log) => log.action)).toEqual([
        AuditAction.ANNOUNCEMENT_CREATE,
        AuditAction.ANNOUNCEMENT_UPDATE,
        AuditAction.ANNOUNCEMENT_DEACTIVATE,
        AuditAction.ANNOUNCEMENT_ACTIVATE,
        AuditAction.ANNOUNCEMENT_DELETE,
      ]);
      expect(
        logs.every((log) => log.entityType === 'Announcement' && log.entityId === item.id),
      ).toBe(true);
      expect(logs[1]).toMatchObject({
        before: { content: 'Một dòng' },
        after: { content: MULTILINE },
      });
      expect(logs[2]).toMatchObject({ before: { isActive: true }, after: { isActive: false } });
      expect(logs[3]).toMatchObject({ before: { isActive: false }, after: { isActive: true } });
      expect(logs[4]).toMatchObject({
        before: { deletedAt: null },
        after: { deletedAt: deletedAt.toISOString() },
      });
    });

    it('lets ADMIN move a staff OWNER announcement to PLAN and back, keeping the creator', async () => {
      const own = await createAnnouncement(prisma, {
        createdById: actors.staffA.id,
        target: 'OWNER',
      });

      const toPlan = await admin()
        .patch(`${URL}/${own.id}`)
        .send({ target: 'PLAN', planId: plan.id, endsAt: ENDS_VN });
      expect(toPlan.status).toBe(200);
      expect(toPlan.body).toMatchObject({
        target: 'PLAN',
        planId: plan.id,
        planName: 'Gói G',
        createdById: actors.staffA.id,
        createdByName: actors.staffA.fullName,
        endsAt: ENDS_UTC,
      });
      const toAll = await admin().patch(`${URL}/${own.id}`).send({ target: 'ALL', endsAt: null });
      expect(toAll.body).toMatchObject({ target: 'ALL', planId: null, endsAt: null });

      const stored = await prisma.announcement.findUniqueOrThrow({ where: { id: own.id } });
      expect(stored).toMatchObject({ createdById: actors.staffA.id, planId: null });
      const logs = await audits();
      expect(logs.map((log) => [log.action, log.before, log.after])).toEqual([
        [
          AuditAction.ANNOUNCEMENT_UPDATE,
          { target: 'OWNER', planId: null, endsAt: null },
          { target: 'PLAN', planId: plan.id, endsAt: ENDS_UTC },
        ],
        [
          AuditAction.ANNOUNCEMENT_UPDATE,
          { target: 'PLAN', planId: plan.id, endsAt: ENDS_UTC },
          { target: 'ALL', planId: null, endsAt: null },
        ],
      ]);
    });
  });

  describe('invalid data (TCCN 1)', () => {
    const base = { title: 'Bảo trì', content: 'Nội dung', level: 'INFO', target: 'ALL' };

    it.each<[string, () => object, string, string]>([
      [
        'PLAN without planId',
        () => ({ ...base, target: 'PLAN' }),
        'planId',
        ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
      ],
      [
        'PLAN with an unknown plan',
        () => ({ ...base, target: 'PLAN', planId: randomUUID() }),
        'planId',
        ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
      ],
      [
        'PLAN with a soft-deleted plan',
        () => ({ ...base, target: 'PLAN', planId: deletedPlan.id }),
        'planId',
        ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
      ],
      [
        'endsAt equal to startsAt',
        () => ({ ...base, startsAt: STARTS_VN, endsAt: STARTS_UTC }),
        'endsAt',
        ANNOUNCEMENT_TIME_ORDER_MESSAGE,
      ],
      [
        'endsAt before startsAt',
        () => ({ ...base, startsAt: ENDS_VN, endsAt: STARTS_VN }),
        'endsAt',
        ANNOUNCEMENT_TIME_ORDER_MESSAGE,
      ],
      [
        'endsAt before now without startsAt',
        () => ({ ...base, endsAt: new Date(NOW.getTime() - MINUTE).toISOString() }),
        'endsAt',
        ANNOUNCEMENT_TIME_ORDER_MESSAGE,
      ],
      [
        'a missing title',
        () => ({ content: 'Nội dung', level: 'INFO', target: 'ALL' }),
        'title',
        ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE,
      ],
      [
        'a missing target',
        () => ({ title: 'Bảo trì', content: 'Nội dung', level: 'INFO' }),
        'target',
        ANNOUNCEMENT_TARGET_MESSAGE,
      ],
    ])('answers 400 on POST for %s, writing nothing', async (_name, body, field, message) => {
      const res = await admin().post(URL).send(body());

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError(field, message),
      });
      expect(await rows()).toEqual([]);
      expect(await audits()).toEqual([]);
    });

    it.each<[string, () => object, string, string]>([
      [
        'endsAt before the stored startsAt',
        () => ({ endsAt: '2026-11-30T00:00:00.000Z' }),
        'endsAt',
        ANNOUNCEMENT_TIME_ORDER_MESSAGE,
      ],
      [
        'startsAt after the stored endsAt',
        () => ({ startsAt: '2027-01-01T00:00:00.000Z' }),
        'endsAt',
        ANNOUNCEMENT_TIME_ORDER_MESSAGE,
      ],
      [
        'PLAN without planId',
        () => ({ target: 'PLAN' }),
        'planId',
        ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
      ],
      [
        'PLAN with a soft-deleted plan',
        () => ({ target: 'PLAN', planId: deletedPlan.id }),
        'planId',
        ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
      ],
      ['an empty title', () => ({ title: '  ' }), 'title', ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE],
    ])('answers 400 on PATCH for %s, the row unchanged', async (_name, body, field, message) => {
      const stored = await createAnnouncement(prisma, {
        createdById: actors.admin.id,
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
      });
      const before = await rows();

      const res = await admin().patch(`${URL}/${stored.id}`).send(body());

      expect({ status: res.status, body: res.body as unknown }).toEqual({
        status: 400,
        body: validationError(field, message),
      });
      expect(await rows()).toEqual(before);
      expect(await audits()).toEqual([]);
    });

    it.each(['abc', randomUUID()])(
      'answers 404 for the id %p on GET, PATCH and DELETE',
      async (id) => {
        for (const res of [
          await admin().get(`${URL}/${id}`),
          await admin().patch(`${URL}/${id}`).send({ title: 'X' }),
          await admin().delete(`${URL}/${id}`),
        ]) {
          expect({ status: res.status, body: res.body as unknown }).toEqual({
            status: 404,
            body: apiError('NOT_FOUND'),
          });
        }
      },
    );
  });

  describe('STAFF only "Khách của tôi" (TCCN 2, 6)', () => {
    let ownA: Announcement;
    let ownB: Announcement;
    let adminAll: Announcement;

    beforeEach(async () => {
      ownA = await createAnnouncement(prisma, { createdById: actors.staffA.id, target: 'OWNER' });
      ownB = await createAnnouncement(prisma, { createdById: actors.staffB.id, target: 'OWNER' });
      adminAll = await createAnnouncement(prisma, { createdById: actors.admin.id, target: 'ALL' });
    });

    it.each<[string, (client: ScopeClient) => Promise<{ status: number; body: unknown }>]>([
      [
        'A creates ALL',
        (c) => c.post(URL).send({ title: 'T', content: 'N', level: 'INFO', target: 'ALL' }),
      ],
      [
        'A creates PLAN',
        (c) =>
          c
            .post(URL)
            .send({ title: 'T', content: 'N', level: 'INFO', target: 'PLAN', planId: plan.id }),
      ],
      ['A moves its OWNER to ALL', (c) => c.patch(`${URL}/${ownA.id}`).send({ target: 'ALL' })],
      [
        'A moves its OWNER to PLAN',
        (c) => c.patch(`${URL}/${ownA.id}`).send({ target: 'PLAN', planId: plan.id }),
      ],
    ])('answers 403 when %s, nothing changes', async (_name, send) => {
      const before = await rows();

      const res = await send(staffA());

      expect({ status: res.status, body: res.body }).toEqual({
        status: 403,
        body: apiError('FORBIDDEN'),
      });
      expect(await rows()).toEqual(before);
      expect(await audits()).toEqual([]);
    });

    it('lists only the announcements each staff member created; ADMIN sees all', async () => {
      expect((await list(staffA())).map((item) => item.id)).toEqual([ownA.id]);
      expect((await list(staffB())).map((item) => item.id)).toEqual([ownB.id]);
      expect((await list(admin())).map((item) => item.id).sort()).toEqual(
        [ownA.id, ownB.id, adminAll.id].sort(),
      );
    });

    it.each<
      [string, (client: ScopeClient, id: string) => Promise<{ status: number; body: unknown }>]
    >([
      ['GET', (c, id) => c.get(`${URL}/${id}`)],
      ['PATCH', (c, id) => c.patch(`${URL}/${id}`).send({ title: 'Đổi', target: 'OWNER' })],
      ['DELETE', (c, id) => c.delete(`${URL}/${id}`)],
    ])('answers 404 to A on %s of announcements of B and of ADMIN', async (_method, send) => {
      const before = await rows();

      for (const id of [ownB.id, adminAll.id]) {
        const res = await send(staffA(), id);
        expect({ status: res.status, body: res.body }).toEqual({
          status: 404,
          body: apiError('NOT_FOUND'),
        });
      }
      expect(await rows()).toEqual(before);
      expect(await audits()).toEqual([]);
    });

    it('lets A create, edit, turn off and delete its own OWNER announcements', async () => {
      const res = await staffA()
        .post(URL)
        .send({ title: 'Của A', content: 'Dòng 1\nDòng 2', level: 'WARNING', target: 'OWNER' });
      expect(res.status).toBe(201);
      const created = res.body as AnnouncementItem;
      expect(created).toMatchObject({
        target: 'OWNER',
        createdById: actors.staffA.id,
        createdByName: actors.staffA.fullName,
      });

      expect((await staffA().patch(`${URL}/${ownA.id}`).send({ title: 'Đã sửa' })).status).toBe(
        200,
      );
      expect((await staffA().patch(`${URL}/${ownA.id}`).send({ isActive: false })).status).toBe(
        200,
      );
      expect((await staffA().delete(`${URL}/${created.id}`)).status).toBe(204);

      expect((await list(staffA())).map((item) => [item.id, item.title, item.isActive])).toEqual([
        [ownA.id, 'Đã sửa', false],
      ]);
      expect((await audits()).map((log) => [log.action, log.actorId])).toEqual([
        [AuditAction.ANNOUNCEMENT_CREATE, actors.staffA.id],
        [AuditAction.ANNOUNCEMENT_UPDATE, actors.staffA.id],
        [AuditAction.ANNOUNCEMENT_DEACTIVATE, actors.staffA.id],
        [AuditAction.ANNOUNCEMENT_DELETE, actors.staffA.id],
      ]);
    });

    it('answers 403 to A editing its own announcement that ADMIN moved to ALL, unless it sends OWNER', async () => {
      await prisma.announcement.update({ where: { id: ownA.id }, data: { target: 'ALL' } });

      const denied = await staffA().patch(`${URL}/${ownA.id}`).send({ title: 'Đổi' });
      expect({ status: denied.status, body: denied.body as unknown }).toEqual({
        status: 403,
        body: apiError('FORBIDDEN'),
      });

      const back = await staffA()
        .patch(`${URL}/${ownA.id}`)
        .send({ title: 'Đổi', target: 'OWNER' });
      expect(back.status).toBe(200);
      expect(back.body).toMatchObject({ title: 'Đổi', target: 'OWNER' });
    });
  });
});
