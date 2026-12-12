import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type ClientAccount,
  type ClientLoginResponse,
  type ClientMeta,
  type ClientRenewalInfo,
  ERROR_MESSAGES,
  ErrorCode,
  LicenseStatus,
} from '@license-system/shared';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import { ENV } from '../src/config/config.module';
import type { Env } from '../src/config/env';
import {
  type AdminUser,
  AdminRole,
  type Customer,
  DurationUnit,
  OrderStatus,
  type Plan,
} from '../src/generated/prisma/client';
import { VietQrService } from '../src/modules/vietqr/vietqr.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import {
  clientApiCall,
  clientLogin,
  createLoginCustomer,
  randomFingerprint,
  setLicenseSettings,
} from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeQrPng } from './support/qr-image';
import {
  type CreateCustomerInput,
  createDevice,
  createOrder,
  createPlan,
} from './support/sales-data';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 2026-12-10 12:00 giờ VN. Đồng hồ của app đứng yên ở mốc này trong cả file. */
const NOW = new Date('2026-12-10T05:00:00.000Z');

/** 23:59:59 giờ VN của ngày VN `NOW` + `days` (hạn dùng như `computeNewExpiry` sinh ra). */
function endOfVnDayPlus(days: number): Date {
  return new Date(Date.UTC(2026, 11, 10 + days, 16, 59, 59));
}

/** Ngân hàng nhận đã lưu (dạng lưu của Setting `bank`). */
const BANK = {
  bin: '970436',
  bankName: 'Vietcombank',
  accountNo: '0123456789',
  accountName: 'CONG TY ABC',
};

/** Cấu hình công ty đã lưu, chưa có logo. */
const COMPANY = {
  name: 'Công ty ABC',
  address: '1 Lê Lợi, Q.1',
  phone: '028 1234 5678',
  zalo: '0901 222 333',
  logoKey: null,
};

const ACCOUNT_KEYS = [
  'fullName',
  'code',
  'username',
  'planName',
  'firstActivatedAt',
  'expiresAt',
  'daysLeft',
  'status',
  'devices',
  'renewals',
  'support',
];
const RENEWAL_ITEM_KEYS = [
  'paidAt',
  'planName',
  'durationValue',
  'durationUnit',
  'amount',
  'newExpiresAt',
];
const RENEWAL_INFO_KEYS = [
  'plans',
  'bank',
  'transferContent',
  'defaultPlanId',
  'qrPngBase64',
  'qrPayload',
  'support',
];
const RENEWAL_PLAN_KEYS = [
  'id',
  'name',
  'description',
  'durationValue',
  'durationUnit',
  'price',
  'maxDevices',
];
const META_KEYS = ['supportPhone', 'supportZalo', 'companyName', 'logoUrl'];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Ảnh PNG giả (đúng magic bytes) dài `size` byte. */
function png(size: number): Buffer {
  const data = Buffer.alloc(size, 3);
  PNG_SIGNATURE.copy(data);
  return data;
}

interface ClientSessionHeaders {
  token: string;
  fingerprint: string;
}

// Mỗi ảnh QR mất ~2 s để giải mã trong sandbox vm của Jest (`pngjs`), như orders-qr.e2e-spec.ts.
jest.setTimeout(30_000);

describe('Client account, renewal info, meta and logo (e2e)', () => {
  const clock = new FakeClock(NOW);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let vietQr: VietQrService;
  let uploadDir: string;
  let ownerA: AdminUser;
  let ownerB: AdminUser;
  let adminToken: string;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-client-account-e2e-'));
    // ENV đọc process.env khi app được dựng, nên phải đặt trước createTestApp.
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    vietQr = app.get(VietQrService);
    expect(app.get<symbol, Env>(ENV).UPLOAD_DIR).toBe(uploadDir);

    ownerA = await prisma.adminUser.update({
      where: { id: (await createAdminUser(prisma, { username: 'client.account.a' })).id },
      data: { fullName: 'Nhân viên A', phone: '0901234567', zalo: '0907654321' },
    });
    ownerB = await prisma.adminUser.update({
      where: { id: (await createAdminUser(prisma, { username: 'client.account.b' })).id },
      data: { fullName: 'Nhân viên B', phone: '0911111111', zalo: null },
    });
    const admin = await createAdminUser(prisma, {
      username: 'client.account.admin',
      role: AdminRole.ADMIN,
    });
    adminToken = app.get(AccessTokenService).sign(admin.id);
    await setLicenseSettings(prisma, { sessionPolicy: 'KICK_OLD' });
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

  // Mỗi test bắt đầu không khách, không gói, không đơn, chưa lưu ngân hàng / công ty / logo.
  beforeEach(async () => {
    await prisma.order.deleteMany();
    await prisma.clientSession.deleteMany();
    await prisma.device.deleteMany();
    await prisma.trialDeviceUsage.deleteMany();
    await prisma.loginEvent.deleteMany();
    await prisma.usageDaily.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.setting.deleteMany({ where: { key: { in: ['bank', 'company'] } } });
    await rm(join(uploadDir, 'logos'), { recursive: true, force: true });
  });

  function supportOf(owner: AdminUser) {
    return { name: owner.fullName, phone: owner.phone, zalo: owner.zalo };
  }

  function saveSetting(key: 'bank' | 'company', value: object) {
    return prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  /** Khách đăng nhập được (mật khẩu mặc định), còn hạn 10 ngày, người phụ trách A. */
  function newCustomer(
    input: Partial<CreateCustomerInput> & { password?: string } = {},
  ): Promise<Customer> {
    return createLoginCustomer(prisma, {
      ownerId: ownerA.id,
      expiresAt: endOfVnDayPlus(10),
      firstActivatedAt: new Date('2026-06-01T02:00:00.000Z'),
      ...input,
    });
  }

  /** Đăng nhập qua `POST /api/client/auth/login` trên máy `deviceName` mới; trả token và vân tay. */
  async function loginSession(
    customer: Pick<Customer, 'username'>,
    deviceName = 'M1',
  ): Promise<ClientSessionHeaders> {
    const fingerprint = randomFingerprint();
    const res = await clientLogin(app, { username: customer.username, fingerprint, deviceName });
    expect(res.status).toBe(200);
    return { token: (res.body as ClientLoginResponse).sessionToken, fingerprint };
  }

  const getAs = (session: Partial<ClientSessionHeaders>, path: string) =>
    clientApiCall(app, 'get', path, session);

  /** Lỗi đúng `{ error: { code, message, details } }`. */
  function expectError(
    res: request.Response,
    status: number,
    code: ErrorCode,
    details: Record<string, unknown> = {},
  ): void {
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message: ERROR_MESSAGES[code], details } });
    expect(Object.keys((res.body as { error: object }).error)).toEqual([
      'code',
      'message',
      'details',
    ]);
  }

  async function accountOf(session: ClientSessionHeaders): Promise<ClientAccount> {
    const res = await getAs(session, '/account');
    expect(res.status).toBe(200);
    const body = res.body as ClientAccount;
    expect(Object.keys(body)).toEqual(ACCOUNT_KEYS);
    return body;
  }

  async function renewalInfoOf(session: ClientSessionHeaders): Promise<ClientRenewalInfo> {
    const res = await getAs(session, '/renewal-info');
    expect(res.status).toBe(200);
    const body = res.body as ClientRenewalInfo;
    expect(Object.keys(body)).toEqual(RENEWAL_INFO_KEYS);
    for (const plan of body.plans) {
      expect(Object.keys(plan)).toEqual(RENEWAL_PLAN_KEYS);
    }
    return body;
  }

  function renewalPlan(plan: Plan) {
    return {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      durationValue: plan.durationValue,
      durationUnit: plan.durationUnit,
      price: plan.price,
      maxDevices: plan.maxDevices,
    };
  }

  /** P1 (mặc định khi gia hạn, 200.000 ₫, sắp thứ 1), P2 (đang bán, sắp thứ 2), P3 ngừng bán. */
  async function renewalPlans(p1: { isActive?: boolean; deletedAt?: Date | null } = {}) {
    // Tạo P2 trước P1: thứ tự trả về theo `sortOrder`, không theo lúc tạo.
    const p2 = await createPlan(prisma, {
      name: 'Gói năm',
      description: null,
      durationValue: 1,
      durationUnit: DurationUnit.YEAR,
      price: 2_000_000,
      maxDevices: 2,
      sortOrder: 2,
    });
    const p1Plan = await createPlan(prisma, {
      name: 'Gói tháng',
      description: 'Dùng 1 tháng',
      price: 200_000,
      sortOrder: 1,
      isDefaultRenewal: true,
      ...p1,
    });
    const p3 = await createPlan(prisma, { name: 'Gói cũ', sortOrder: 0, isActive: false });
    return { p1: p1Plan, p2, p3 };
  }

  describe('GET /api/client/account (TCCN 1)', () => {
    it('returns the session customer with the 5 latest completed orders and the owner contact', async () => {
      const g = await createPlan(prisma, { name: 'Gói G', maxDevices: 2 });
      const k = await newCustomer({
        fullName: 'Nguyễn Văn K',
        username: 'khach.k',
        currentPlanId: g.id,
        maxDevices: 2,
      });
      await createDevice(prisma, { customerId: k.id, revokedAt: new Date(NOW.getTime() - DAY) });
      const session = await loginSession(k, 'M1');

      // Khách khác (người phụ trách B) có đơn mới hơn mọi đơn của K: không được lẫn vào.
      const other = await newCustomer({ ownerId: ownerB.id, fullName: 'Trần Thị L' });
      await createOrder(prisma, {
        customerId: other.id,
        createdById: ownerB.id,
        paidAt: new Date(NOW.getTime() - HOUR),
        amountDue: 777_000,
      });

      // 6 đơn hoàn tất của K, tạo lệch thứ tự ngày thu; đơn cũ nhất (60 ngày) bị cắt.
      const paid = (days: number) => new Date(NOW.getTime() - days * DAY);
      const completed = async (days: number, input: Partial<Parameters<typeof createOrder>[1]>) =>
        createOrder(prisma, {
          customerId: k.id,
          createdById: ownerA.id,
          planId: g.id,
          paidAt: paid(days),
          ...input,
        });
      const o30 = await completed(30, { amountDue: 300_000 });
      const o60 = await completed(60, { amountDue: 600_000 });
      const o10 = await completed(10, { amountDue: 200_000, amountReceived: 150_000 });
      const o50 = await completed(50, { amountDue: 500_000 });
      const o20 = await completed(20, { amountDue: 250_000, planId: null });
      const o40 = await completed(40, { amountDue: 400_000 });
      await prisma.order.update({
        where: { id: o20.id },
        data: { durationValue: 45, durationUnit: DurationUnit.DAY },
      });
      await prisma.order.update({
        where: { id: o10.id },
        data: { newExpiresAt: endOfVnDayPlus(10) },
      });
      // Đơn chờ và đơn đã void (ngày thu mới nhất) không phải lần gia hạn.
      await createOrder(prisma, {
        customerId: k.id,
        createdById: ownerA.id,
        status: OrderStatus.PENDING,
        amountDue: 111_000,
      });
      await createOrder(prisma, {
        customerId: k.id,
        createdById: ownerA.id,
        status: OrderStatus.VOIDED,
        paidAt: paid(1),
        amountDue: 222_000,
      });

      const account = await accountOf(session);

      expect(account).toEqual({
        fullName: 'Nguyễn Văn K',
        code: k.code,
        username: 'khach.k',
        planName: 'Gói G',
        firstActivatedAt: '2026-06-01T02:00:00.000Z',
        expiresAt: endOfVnDayPlus(10).toISOString(),
        daysLeft: 10,
        status: LicenseStatus.ACTIVE,
        devices: { used: 1, max: 2, currentName: 'M1' },
        renewals: [
          {
            paidAt: paid(10).toISOString(),
            planName: 'Gói G',
            durationValue: 1,
            durationUnit: 'MONTH',
            amount: 150_000,
            newExpiresAt: endOfVnDayPlus(10).toISOString(),
          },
          {
            paidAt: paid(20).toISOString(),
            planName: null,
            durationValue: 45,
            durationUnit: 'DAY',
            amount: 250_000,
            newExpiresAt: null,
          },
          ...[o30, o40, o50].map((order) => ({
            paidAt: order.paidAt!.toISOString(),
            planName: 'Gói G',
            durationValue: 1,
            durationUnit: 'MONTH',
            amount: order.amountDue,
            newExpiresAt: null,
          })),
        ],
        support: { name: 'Nhân viên A', phone: '0901234567', zalo: '0907654321' },
      });
      for (const item of account.renewals) {
        expect(Object.keys(item)).toEqual(RENEWAL_ITEM_KEYS);
      }
      expect(Object.keys(account.devices)).toEqual(['used', 'max', 'currentName']);
      expect(Object.keys(account.support)).toEqual(['name', 'phone', 'zalo']);
      expect(o60.paidAt).not.toBeNull();

      // Không có trường mật khẩu, không dữ liệu của khách khác.
      const text = JSON.stringify(account);
      expect(text).not.toMatch(/password/i);
      expect(text).not.toContain(k.passwordHash);
      expect(text).not.toContain(other.code);
      expect(text).not.toContain('Trần Thị L');
      expect(text).not.toContain('Nhân viên B');
      for (const amount of [600_000, 777_000, 111_000, 222_000]) {
        expect(account.renewals.map((r) => r.amount)).not.toContain(amount);
      }
    });

    it('answers PENDING_PAYMENT with null dates for a customer not activated yet', async () => {
      const k = await newCustomer({ expiresAt: null, firstActivatedAt: null });
      const session = await loginSession(k, 'Laptop');

      expect(await accountOf(session)).toMatchObject({
        planName: null,
        firstActivatedAt: null,
        expiresAt: null,
        daysLeft: null,
        status: LicenseStatus.PENDING_PAYMENT,
        devices: { used: 1, max: 1, currentName: 'Laptop' },
        renewals: [],
      });
    });

    it('answers TRIAL, EXPIRED and LOCKED like the envelope, never UPDATE_REQUIRED', async () => {
      await prisma.setting.upsert({
        where: { key: 'app' },
        create: { key: 'app', value: { latestVersion: null, minSupportedVersion: '9.0.0' } },
        update: { value: { latestVersion: null, minSupportedVersion: '9.0.0' } },
      });
      try {
        // Khách dùng thử thật (Story 2.10): có hạn nhưng chưa có đơn nào nên chưa có ngày kích hoạt.
        const trial = await newCustomer({
          isTrial: true,
          expiresAt: endOfVnDayPlus(2),
          firstActivatedAt: null,
        });
        const expired = await newCustomer({ expiresAt: endOfVnDayPlus(-3) });
        const locked = await newCustomer();
        const trialSession = await loginSession(trial);
        const expiredSession = await loginSession(expired);
        const lockedSession = await loginSession(locked);
        // Khóa sau khi đăng nhập: guard cho qua, trạng thái là LOCKED.
        await prisma.customer.update({
          where: { id: locked.id },
          data: { locked: true, lockedReason: 'Nợ tiền', lockedAt: NOW },
        });

        expect(await accountOf(trialSession)).toMatchObject({
          status: 'TRIAL',
          firstActivatedAt: null,
          expiresAt: endOfVnDayPlus(2).toISOString(),
          daysLeft: 2,
        });
        expect(await accountOf(expiredSession)).toMatchObject({ status: 'EXPIRED', daysLeft: -3 });
        expect(await accountOf(lockedSession)).toMatchObject({ status: 'LOCKED', daysLeft: 10 });
      } finally {
        await prisma.setting.deleteMany({ where: { key: 'app' } });
      }
    });
  });

  describe('GET /api/client/renewal-info (TCCN 2)', () => {
    it('returns plans on sale, the bank, "GH" + code and the VietQR of the default plan', async () => {
      await saveSetting('bank', BANK);
      const { p1, p2 } = await renewalPlans();
      await createPlan(prisma, { name: 'Gói đã xóa', sortOrder: 0, deletedAt: NOW });
      const k = await newCustomer({ code: 'KH000123' });
      const session = await loginSession(k);

      const info = await renewalInfoOf(session);

      const expectedPayload = vietQr.buildPayload({
        bin: BANK.bin,
        accountNo: BANK.accountNo,
        amount: 200_000,
        content: 'GH KH000123',
      });
      expect(info).toEqual({
        plans: [renewalPlan(p1), renewalPlan(p2)],
        bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
        transferContent: 'GH KH000123',
        defaultPlanId: p1.id,
        qrPngBase64: expect.any(String),
        qrPayload: expectedPayload,
        support: supportOf(ownerA),
      });
      // Số tiền 200000 (trường 54) và nội dung "GH KH000123" (trường 62, mục 08).
      expect(info.qrPayload).toContain('5406200000');
      expect(info.qrPayload).toContain('0811GH KH000123');
      expect(info.qrPngBase64).toMatch(/^[A-Za-z0-9+/]+=*$/);
      const image = Buffer.from(info.qrPngBase64!, 'base64');
      expect(image.subarray(0, 8)).toEqual(PNG_SIGNATURE);
      expect(decodeQrPng(image).text).toBe(info.qrPayload);
      // `bank` không có BIN (BIN chỉ nằm trong chuỗi VietQR).
      expect(Object.keys(info.bank!)).toEqual(['bankName', 'accountNo', 'accountName']);
    });
  });

  describe('GET /api/client/renewal-info without a bank or a default plan (TCCN 3)', () => {
    it.each<[string, object | null]>([
      ['no bank saved', null],
      ['a bank without BIN', { ...BANK, bin: '' }],
      ['a bank without account number', { ...BANK, accountNo: '' }],
    ])('answers 200 with bank and QR null for %s', async (_label, bank) => {
      if (bank) {
        await saveSetting('bank', bank);
      }
      const { p1, p2 } = await renewalPlans();
      const k = await newCustomer({ code: 'KH000123' });
      const session = await loginSession(k);

      expect(await renewalInfoOf(session)).toEqual({
        plans: [renewalPlan(p1), renewalPlan(p2)],
        bank: null,
        transferContent: 'GH KH000123',
        defaultPlanId: null,
        qrPngBase64: null,
        qrPayload: null,
        support: supportOf(ownerA),
      });
    });

    it.each<[string, { isActive?: boolean; deletedAt?: Date | null }]>([
      ['no longer on sale', { isActive: false }],
      ['soft-deleted', { deletedAt: NOW }],
    ])('answers 200 with the bank and QR null when the default plan is %s', async (_l, p1) => {
      await saveSetting('bank', BANK);
      const { p2 } = await renewalPlans(p1);
      const k = await newCustomer({ code: 'KH000123' });
      const session = await loginSession(k);

      expect(await renewalInfoOf(session)).toEqual({
        plans: [renewalPlan(p2)],
        bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
        transferContent: 'GH KH000123',
        defaultPlanId: null,
        qrPngBase64: null,
        qrPayload: null,
        support: supportOf(ownerA),
      });
    });
  });

  describe('GET /api/client/meta and /logo (TCCN 4)', () => {
    const anonymous = () => ({ appVersion: null });

    it('serves the company contact and the logo without a token', async () => {
      await saveSetting('company', COMPANY);

      const meta = await clientApiCall(app, 'get', '/meta', anonymous()).expect(200);
      expect(Object.keys(meta.body as object)).toEqual(META_KEYS);
      expect(meta.body).toEqual({
        supportPhone: '028 1234 5678',
        supportZalo: '0901 222 333',
        companyName: 'Công ty ABC',
        logoUrl: null,
      } satisfies ClientMeta);
      expectError(await clientApiCall(app, 'get', '/logo', anonymous()), 404, ErrorCode.NOT_FOUND);

      // Admin tải logo PNG (Story 1.9).
      const data = png(2048);
      await request(app.getHttpServer())
        .post('/api/admin/settings/company/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', data, { filename: 'logo.png', contentType: 'image/png' })
        .expect(200);

      const after = await clientApiCall(app, 'get', '/meta', anonymous()).expect(200);
      expect(after.body).toEqual({
        supportPhone: '028 1234 5678',
        supportZalo: '0901 222 333',
        companyName: 'Công ty ABC',
        logoUrl: '/api/client/logo',
      });
      const logo = await request(app.getHttpServer())
        .get((after.body as ClientMeta).logoUrl!)
        .buffer(true)
        .expect(200);
      expect(logo.headers['content-type']).toBe('image/png');
      expect(logo.headers['cache-control']).toBe('no-store');
      expect(Buffer.compare(logo.body as Buffer, data)).toBe(0);

      // Route logo của web admin vẫn cần đăng nhập (giữ quyền ADMIN, Story 1.9).
      const adminLogo = await request(app.getHttpServer()).get('/api/admin/settings/company/logo');
      expect(adminLogo.status).toBe(401);
    });

    it('answers the stored defaults before the company is saved', async () => {
      const meta = await clientApiCall(app, 'get', '/meta', anonymous()).expect(200);

      expect(meta.body).toEqual({
        supportPhone: '',
        supportZalo: '',
        companyName: '',
        logoUrl: null,
      });
    });
  });

  describe('scope of the session (TCCN 8, read)', () => {
    it('lets each session read only its own customer', async () => {
      await saveSetting('bank', BANK);
      await renewalPlans();
      const k = await newCustomer({ fullName: 'Khách K', code: 'KH000123' });
      const l = await newCustomer({ ownerId: ownerB.id, fullName: 'Khách L', code: 'KH000456' });
      const sessionK = await loginSession(k, 'Máy của K');
      const sessionL = await loginSession(l, 'Máy của L');

      const accountL = await accountOf(sessionL);
      expect(accountL).toMatchObject({
        fullName: 'Khách L',
        code: 'KH000456',
        username: l.username,
        devices: { used: 1, max: 1, currentName: 'Máy của L' },
        support: { name: 'Nhân viên B', phone: '0911111111', zalo: null },
      });
      expect(JSON.stringify(accountL)).not.toContain('KH000123');
      expect(JSON.stringify(accountL)).not.toContain('Khách K');

      const infoL = await renewalInfoOf(sessionL);
      expect(infoL.transferContent).toBe('GH KH000456');
      expect(infoL.support).toEqual(supportOf(ownerB));
      expect(decodeQrPng(Buffer.from(infoL.qrPngBase64!, 'base64')).text).toContain(
        '0811GH KH000456',
      );

      const accountK = await accountOf(sessionK);
      expect(accountK).toMatchObject({ fullName: 'Khách K', code: 'KH000123' });
      expect((await renewalInfoOf(sessionK)).transferContent).toBe('GH KH000123');
    });

    it.each(['/account', '/renewal-info'])(
      'answers 401 SESSION_REVOKED on %s for a web admin token or no token',
      async (path) => {
        const k = await newCustomer();
        const { fingerprint } = await loginSession(k);

        expectError(
          await getAs({ token: adminToken, fingerprint }, path),
          401,
          ErrorCode.SESSION_REVOKED,
        );
        expectError(await getAs({ fingerprint }, path), 401, ErrorCode.SESSION_REVOKED);
      },
    );

    it('answers 401 SESSION_REVOKED for the token of K with the fingerprint of L', async () => {
      const sessionK = await loginSession(await newCustomer());
      const sessionL = await loginSession(await newCustomer({ ownerId: ownerB.id }));

      expectError(
        await getAs({ token: sessionK.token, fingerprint: sessionL.fingerprint }, '/account'),
        401,
        ErrorCode.SESSION_REVOKED,
      );
    });
  });
});
