import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuditAction,
  AuditEntityType,
  type AuditLogItem,
  CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE,
  CUSTOMER_ORDER_UNEXPECTED_MESSAGE,
  CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  CustomerStatus,
  ERROR_MESSAGES,
  type OrderItem,
  type Paginated,
  RECEIPT_IMAGE_UNEXPECTED_MESSAGE,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DurationUnit, type Plan } from '../src/generated/prisma/client';
import { SETTING_DEFAULTS } from '../src/modules/settings/defaults';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createPlan } from './support/sales-data';
import { type ScopeActors, type ScopeClient, createScopeActors } from './support/scope-actors';

/*
 * Khách dùng thử (Story 2.10): `POST /customers` với `activation: TRIAL`, `GET /customers/trial-days`,
 * đơn trả phí đầu tiên của khách thử, Tag / bộ lọc / số đếm của khách thử. Đồng hồ giả bắt đầu ở
 * 02/01/2027 10:00 giờ VN, mỗi test tua tới mốc của mình. Ảnh biên lai (ca bị từ chối) dưới một
 * `UPLOAD_DIR` tạm riêng của file này. Phạm vi theo vai trò: scope-matrix.e2e-spec.ts.
 */

const CUSTOMERS_URL = '/api/admin/customers';
const TRIAL_DAYS_URL = `${CUSTOMERS_URL}/trial-days`;
const ORDERS_URL = '/api/admin/orders';
const LICENSE_SETTINGS_URL = '/api/admin/settings/license';
const CUSTOMER_AUDIT_URL = `/api/admin/audit-logs?entityType=${AuditEntityType.CUSTOMER}&pageSize=100`;

/** 02/01/2027 10:00 giờ VN: đồng hồ bắt đầu ở đây. */
const JAN_2 = new Date('2027-01-02T03:00:00.000Z');
/** 08/01/2027 10:00 giờ VN (TCCN 1: "hôm nay 08/01"). */
const JAN_8 = new Date('2027-01-08T03:00:00.000Z');
/** 09/01/2027 10:00 giờ VN (TCCN 2: xác nhận đơn đầu tiên). */
const JAN_9 = new Date('2027-01-09T03:00:00.000Z');
/** 10/01/2027 10:00 giờ VN (TCCN 4: khách thử còn 1 ngày). */
const JAN_10 = new Date('2027-01-10T03:00:00.000Z');
/** 05/01/2027 23:59:59 giờ VN: hạn thử 3 ngày của khách tạo 02/01. */
const JAN_5_END = '2027-01-05T16:59:59.000Z';
/** 11/01/2027 23:59:59 giờ VN: hạn thử 3 ngày của khách tạo 08/01. */
const JAN_11_END = '2027-01-11T16:59:59.000Z';
/** 13/01/2027 23:59:59 giờ VN: hạn thử 5 ngày của khách tạo 08/01. */
const JAN_13_END = '2027-01-13T16:59:59.000Z';
const PAYMENT = { amountReceived: 500_000, paymentMethod: 'BANK_TRANSFER' } as const;

let bodyCounter = 0;

/** Body tạo khách hợp lệ, mỗi lần một username mới. */
function body(overrides: Record<string, unknown> = {}) {
  bodyCounter += 1;
  return {
    fullName: `Khách thử ${bodyCounter}`,
    username: `khach.thu.${bodyCounter}`,
    password: 'Mat-khau-1',
    ...overrides,
  };
}

/** Ảnh PNG giả (đúng magic bytes) dài `size` byte. */
function png(size = 64): Buffer {
  const data = Buffer.alloc(size, 7);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  return data;
}

/** Mọi file dưới `dir`, đường dẫn tương đối, đã sắp xếp. */
async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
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

describe('Trial customers (e2e)', () => {
  const clock = new FakeClock(JAN_2);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let uploadDir: string;
  /** Gói 1 tháng 500.000 ₫, đang bán. */
  let plan: Plan;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-customers-trial-e2e-'));
    // ENV đọc process.env khi app được dựng, nên phải đặt trước createTestApp.
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
  });

  beforeEach(async () => {
    setNow(JAN_8);
    await prisma.notification.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.counter.deleteMany();
    await rm(join(uploadDir, 'receipts'), { recursive: true, force: true });
    plan = await createPlan(prisma, {
      name: 'Gói 1 tháng',
      durationValue: 1,
      durationUnit: DurationUnit.MONTH,
      price: 500_000,
      maxDevices: 1,
    });
  });

  const asAdmin = (): ScopeClient => actors.asAdmin();
  const asA = (): ScopeClient => actors.asStaff(actors.staffA);

  /** Tua đồng hồ giả tới `date` (FakeClock chỉ có `advance`). */
  function setNow(date: Date): void {
    clock.advance(date.getTime() - clock.now().getTime());
  }

  /** Tạo khách dùng thử qua API, trả khách vừa tạo. */
  async function createTrial(
    client: ScopeClient,
    overrides: Record<string, unknown> = {},
  ): Promise<CustomerCreateResult> {
    const res = await client.post(CUSTOMERS_URL).send(body({ activation: 'TRIAL', ...overrides }));
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: expect.anything(),
    });
    return res.body as CustomerCreateResult;
  }

  async function detailOf(client: ScopeClient, id: string): Promise<CustomerDetail> {
    const res = await client.get(`${CUSTOMERS_URL}/${id}`);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as CustomerDetail;
  }

  async function listOf(
    client: ScopeClient,
    query: Record<string, string> = {},
  ): Promise<CustomerList> {
    const res = await client.get(CUSTOMERS_URL).query(query);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.anything(),
    });
    return res.body as CustomerList;
  }

  async function setTrialDays(trialDays: number): Promise<void> {
    await asAdmin()
      .put(LICENSE_SETTINGS_URL)
      .send({ ...SETTING_DEFAULTS.license, trialDays })
      .expect(200);
  }

  function counts() {
    return Promise.all([
      prisma.customer.count(),
      prisma.order.count(),
      prisma.auditLog.count(),
      listFiles(uploadDir),
    ]);
  }

  it('creates a 3-day trial ending 11/01 23:59:59 VN, without an order, a plan or a first activation (TCCN 1)', async () => {
    expect(SETTING_DEFAULTS.license.trialDays).toBe(3);
    const res = await asA()
      .post(CUSTOMERS_URL)
      .send(body({ fullName: 'Khách dùng thử', activation: 'TRIAL', maxDevices: 2 }));
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: {
        id: expect.any(String) as string,
        code: expect.stringMatching(/^KH\d{6}$/) as string,
        username: expect.stringMatching(/^khach\.thu\.\d+$/) as string,
        fullName: 'Khách dùng thử',
        phone: null,
        email: null,
        plan: null,
        expiresAt: JAN_11_END,
        daysLeft: 3,
        status: CustomerStatus.TRIAL,
        isTrial: true,
        maxDevices: 2,
        activeDevices: 0,
        lastLoginAt: null,
        createdAt: expect.any(String) as string,
      },
    });
    const created = res.body as CustomerCreateResult;
    expect(created).not.toHaveProperty('order');

    expect(await prisma.customer.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
      isTrial: true,
      expiresAt: new Date(JAN_11_END),
      firstActivatedAt: null,
      currentPlanId: null,
      ownerId: actors.staffA.id,
      createdById: actors.staffA.id,
    });
    expect(await prisma.order.count()).toBe(0);

    // TCCN 5: ADMIN thấy đúng một bản ghi tạo khách gắn khách đó, ghi rõ chế độ dùng thử.
    const audit = await asAdmin().get(CUSTOMER_AUDIT_URL).expect(200);
    const logs = (audit.body as Paginated<AuditLogItem>).items;
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action: AuditAction.CUSTOMER_CREATE,
      entityId: created.id,
      customerId: created.id,
      actorId: actors.staffA.id,
      after: { activation: 'TRIAL', isTrial: true, expiresAt: JAN_11_END, currentPlanId: null },
    });
    const json = JSON.stringify(audit.body);
    expect(json).not.toContain('passwordHash');
    expect(json).not.toContain('$argon2');
  });

  it('labels and ends the trial with the configured trialDays (5)', async () => {
    expect(await asA().get(TRIAL_DAYS_URL).expect(200)).toHaveProperty('body', { trialDays: 3 });

    await setTrialDays(5);
    const res = await asA().get(TRIAL_DAYS_URL);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: { trialDays: 5 },
    });

    const created = await createTrial(asA());
    expect(created).toMatchObject({
      expiresAt: JAN_13_END,
      daysLeft: 5,
      status: CustomerStatus.TRIAL,
      isTrial: true,
    });
  });

  it('answers 400 on its field for a wrong trial body, writing nothing', async () => {
    const before = await counts();

    const cases: [Record<string, unknown>, string, string][] = [
      [
        { activation: 'TRIAL', order: { planId: plan.id } },
        'order',
        CUSTOMER_ORDER_UNEXPECTED_MESSAGE,
      ],
      [{ activation: 'TRIAL', payment: PAYMENT }, 'payment', CUSTOMER_PAYMENT_UNEXPECTED_MESSAGE],
      [{ activation: 'BOGUS' }, 'activation', CUSTOMER_ACTIVATION_UNSUPPORTED_MESSAGE],
    ];
    for (const [extra, field, message] of cases) {
      const res = await asA().post(CUSTOMERS_URL).send(body(extra));
      expect({ extra, status: res.status, body: res.body as unknown }).toEqual({
        extra,
        status: 400,
        body: validationError(field, message),
      });
    }

    const multipart = await asA()
      .post(CUSTOMERS_URL)
      .field('fullName', 'Khách thử có ảnh')
      .field('username', 'khach.thu.co.anh')
      .field('password', 'Mat-khau-1')
      .field('activation', 'TRIAL')
      .attach('receiptImage', png(), { filename: 'a.png', contentType: 'image/png' });
    expect({ status: multipart.status, body: multipart.body as unknown }).toEqual({
      status: 400,
      body: validationError('receiptImage', RECEIPT_IMAGE_UNEXPECTED_MESSAGE),
    });

    expect(await counts()).toEqual(before);
  });

  it('turns both trials into NEW paid orders, chaining the remaining trial (TCCN 2)', async () => {
    // K2 dùng thử từ 02/01: hết hạn thử 05/01. K1 dùng thử từ 08/01: còn hạn tới 11/01.
    setNow(JAN_2);
    const k2 = await createTrial(asA(), { fullName: 'Khách hai' });
    expect(k2.expiresAt).toBe(JAN_5_END);
    setNow(JAN_8);
    const k1 = await createTrial(asA(), { fullName: 'Khách một' });
    expect(k1.expiresAt).toBe(JAN_11_END);

    setNow(JAN_9);
    const expected: [CustomerCreateResult, string, string][] = [
      [k1, JAN_11_END, '2027-02-11T16:59:59.000Z'],
      [k2, JAN_5_END, '2027-02-09T16:59:59.000Z'],
    ];
    for (const [trial, prevExpiresAt, newExpiresAt] of expected) {
      const created = await asA().post(ORDERS_URL).send({ customerId: trial.id, planId: plan.id });
      expect({ status: created.status, body: created.body as unknown }).toEqual({
        status: 201,
        body: expect.objectContaining({ customerId: trial.id, type: 'NEW', status: 'PENDING' }),
      });
      const order = created.body as OrderItem;

      const confirmed = await asA().post(`${ORDERS_URL}/${order.id}/confirm`).send(PAYMENT);
      expect({ status: confirmed.status, body: confirmed.body as unknown }).toEqual({
        status: 200,
        body: expect.objectContaining({
          id: order.id,
          type: 'NEW',
          status: 'COMPLETED',
          prevExpiresAt,
          newExpiresAt,
        }),
      });

      expect(await detailOf(asA(), trial.id)).toMatchObject({
        isTrial: false,
        status: CustomerStatus.ACTIVE,
        expiresAt: newExpiresAt,
        firstActivatedAt: JAN_9.toISOString(),
        plan: { id: plan.id, name: 'Gói 1 tháng' },
      });
    }
  });

  it('shows a trial with 3 days left as TRIAL in the list and the detail (TCCN 3)', async () => {
    expect(SETTING_DEFAULTS.license.warnDays).toBe(2);
    const created = await createTrial(asA());

    const list = await listOf(asA());
    expect(list.items).toEqual([
      expect.objectContaining({
        id: created.id,
        status: CustomerStatus.TRIAL,
        isTrial: true,
        daysLeft: 3,
      }),
    ]);
    expect(list.counts).toMatchObject({ ALL: 1, TRIAL: 1, EXPIRING_SOON: 0 });
    expect(await detailOf(asA(), created.id)).toMatchObject({
      status: CustomerStatus.TRIAL,
      isTrial: true,
      daysLeft: 3,
    });
  });

  it('counts and filters a trial with 1 day left in both Sắp hết hạn and Dùng thử (TCCN 4)', async () => {
    const created = await createTrial(asA());
    setNow(JAN_10);

    const list = await listOf(asA());
    expect(list.items).toEqual([
      expect.objectContaining({
        id: created.id,
        status: CustomerStatus.EXPIRING_SOON,
        isTrial: true,
        daysLeft: 1,
      }),
    ]);
    expect(list.counts).toMatchObject({ ALL: 1, TRIAL: 1, EXPIRING_SOON: 1, ACTIVE: 0 });
    for (const status of ['EXPIRING_SOON', 'TRIAL']) {
      const filtered = await listOf(asA(), { status });
      expect({ status, ids: filtered.items.map((item) => item.id) }).toEqual({
        status,
        ids: [created.id],
      });
    }
    expect((await listOf(asA(), { status: 'ACTIVE' })).items).toEqual([]);
    expect(await detailOf(asA(), created.id)).toMatchObject({
      status: CustomerStatus.EXPIRING_SOON,
      isTrial: true,
      daysLeft: 1,
    });
  });
});
