import { LicenseStatus } from '@license-system/shared';
import type { ClientSessionContext } from '../../common/auth/client-request';
import type { Clock } from '../../common/time/clock';
import type { PrismaService } from '../../prisma/prisma.service';
import type { BankSettings, CompanySettings } from '../settings/defaults';
import type { SettingsService } from '../settings/settings.service';
import type { VietQrService } from '../vietqr/vietqr.service';
import {
  ACCOUNT_RENEWALS_LIMIT,
  CLIENT_LOGO_URL,
  ClientAccountService,
  accountStatus,
} from './client-account.service';

/** 2026-12-10 12:00 giờ VN. */
const NOW = new Date('2026-12-10T05:00:00.000Z');
const CUSTOMER_ID = '6f1c0000-0000-4000-8000-000000000002';
const DEVICE_ID = 'a3b90000-0000-4000-8000-000000000003';
const SESSION_ID = 'c0de0000-0000-4000-8000-000000000001';
const CTX: ClientSessionContext = {
  sessionId: SESSION_ID,
  customerId: CUSTOMER_ID,
  deviceId: DEVICE_ID,
  fingerprint: 'a'.repeat(64),
  appVersion: '1.2.0',
  ip: '203.0.113.9',
};
const OWNER = { fullName: 'Nhân viên A', phone: '0901234567', zalo: '0907654321' };
const SUPPORT = { name: 'Nhân viên A', phone: '0901234567', zalo: '0907654321' };

/** 23:59:59 giờ VN của ngày VN `NOW` + `days`. */
function endOfVnDayPlus(days: number): Date {
  return new Date(Date.UTC(2026, 11, 10 + days, 16, 59, 59));
}

interface CustomerRow {
  fullName: string;
  code: string;
  username: string;
  firstActivatedAt: Date | null;
  expiresAt: Date | null;
  deletedAt: Date | null;
  locked: boolean;
  isTrial: boolean;
  maxDevices: number;
  plan: { name: string } | null;
  owner: typeof OWNER;
}

function customerRow(overrides: Partial<CustomerRow> = {}): CustomerRow {
  return {
    fullName: 'Nguyễn Văn K',
    code: 'KH000123',
    username: 'khachk',
    firstActivatedAt: new Date('2026-01-05T03:00:00.000Z'),
    expiresAt: endOfVnDayPlus(10),
    deletedAt: null,
    locked: false,
    isTrial: false,
    maxDevices: 2,
    plan: { name: 'Gói 1 tháng' },
    owner: OWNER,
    ...overrides,
  };
}

interface PlanRow {
  id: string;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: 'DAY' | 'MONTH' | 'YEAR';
  price: number;
  maxDevices: number;
  isDefaultRenewal: boolean;
}

const P1: PlanRow = {
  id: '11110000-0000-4000-8000-000000000001',
  name: 'Gói tháng',
  description: 'Dùng 1 tháng',
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 200_000,
  maxDevices: 1,
  isDefaultRenewal: true,
};
const P2: PlanRow = {
  id: '11110000-0000-4000-8000-000000000002',
  name: 'Gói năm',
  description: null,
  durationValue: 1,
  durationUnit: 'YEAR',
  price: 2_000_000,
  maxDevices: 2,
  isDefaultRenewal: false,
};

const BANK: BankSettings = {
  bin: '970436',
  bankName: 'Vietcombank',
  accountNo: '0123456789',
  accountName: 'CONG TY ABC',
};

const COMPANY: CompanySettings = {
  name: 'Công ty ABC',
  address: '1 Lê Lợi',
  phone: '028 1234 5678',
  zalo: '0901',
  logoKey: null,
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

interface SetupOptions {
  customer?: CustomerRow;
  used?: number;
  deviceName?: string;
  orders?: unknown[];
  plans?: PlanRow[];
  bank?: BankSettings;
  company?: CompanySettings;
}

function setup({
  customer = customerRow(),
  used = 1,
  deviceName = 'M1',
  orders = [],
  plans = [P1, P2],
  bank = BANK,
  company = COMPANY,
}: SetupOptions = {}) {
  const prisma = {
    customer: { findUniqueOrThrow: jest.fn().mockResolvedValue(customer) },
    device: {
      count: jest.fn().mockResolvedValue(used),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ name: deviceName }),
    },
    order: { findMany: jest.fn().mockResolvedValue(orders) },
    plan: { findMany: jest.fn().mockResolvedValue(plans) },
  };
  const settings = {
    get: jest.fn((group: string) => Promise.resolve(group === 'bank' ? bank : company)),
    readCompanyLogo: jest.fn().mockResolvedValue({ data: PNG, contentType: 'image/png' }),
  };
  const vietQr = {
    buildPayload: jest.fn().mockReturnValue('QR-PAYLOAD'),
    renderPng: jest.fn().mockResolvedValue(PNG),
  };
  const clock: Clock = { now: () => NOW };
  const service = new ClientAccountService(
    prisma as unknown as PrismaService,
    settings as unknown as SettingsService,
    vietQr as unknown as VietQrService,
    clock,
  );
  return { service, prisma, settings, vietQr };
}

describe('accountStatus', () => {
  const base = { deletedAt: null, locked: false, expiresAt: endOfVnDayPlus(3), isTrial: false };

  it.each([
    ['ACTIVE', base, LicenseStatus.ACTIVE],
    ['TRIAL', { ...base, isTrial: true }, LicenseStatus.TRIAL],
    ['EXPIRED', { ...base, expiresAt: NOW }, LicenseStatus.EXPIRED],
    ['PENDING_PAYMENT', { ...base, expiresAt: null }, LicenseStatus.PENDING_PAYMENT],
    ['LOCKED', { ...base, locked: true }, LicenseStatus.LOCKED],
    ['DELETED', { ...base, deletedAt: NOW, locked: true }, LicenseStatus.DELETED],
  ])('is %s like the envelope', (_label, customer, status) => {
    expect(accountStatus(customer, NOW)).toBe(status);
  });
});

describe('ClientAccountService.account', () => {
  it('maps the session customer with every key of ClientAccount in order', async () => {
    const paidAt = new Date('2026-12-01T02:00:00.000Z');
    const { service, prisma } = setup({
      orders: [
        {
          paidAt,
          durationValue: 1,
          durationUnit: 'MONTH',
          amountDue: 200_000,
          amountReceived: 180_000,
          newExpiresAt: endOfVnDayPlus(10),
          plan: { name: 'Gói tháng' },
        },
        {
          paidAt: new Date('2026-11-01T02:00:00.000Z'),
          durationValue: 45,
          durationUnit: 'DAY',
          amountDue: 300_000,
          amountReceived: null,
          newExpiresAt: null,
          plan: null,
        },
      ],
    });

    const account = await service.account(CTX);

    expect(Object.keys(account)).toEqual([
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
    ]);
    expect(account).toEqual({
      fullName: 'Nguyễn Văn K',
      code: 'KH000123',
      username: 'khachk',
      planName: 'Gói 1 tháng',
      firstActivatedAt: '2026-01-05T03:00:00.000Z',
      expiresAt: '2026-12-20T16:59:59.000Z',
      daysLeft: 10,
      status: LicenseStatus.ACTIVE,
      devices: { used: 1, max: 2, currentName: 'M1' },
      renewals: [
        {
          paidAt: '2026-12-01T02:00:00.000Z',
          planName: 'Gói tháng',
          durationValue: 1,
          durationUnit: 'MONTH',
          amount: 180_000,
          newExpiresAt: '2026-12-20T16:59:59.000Z',
        },
        {
          paidAt: '2026-11-01T02:00:00.000Z',
          planName: null,
          durationValue: 45,
          durationUnit: 'DAY',
          amount: 300_000,
          newExpiresAt: null,
        },
      ],
      support: SUPPORT,
    });
    expect(Object.keys(account.renewals[0]!)).toEqual([
      'paidAt',
      'planName',
      'durationValue',
      'durationUnit',
      'amount',
      'newExpiresAt',
    ]);
    expect(Object.keys(account.devices)).toEqual(['used', 'max', 'currentName']);
    expect(Object.keys(account.support)).toEqual(['name', 'phone', 'zalo']);

    // Mọi truy vấn theo khách / thiết bị của phiên.
    expect(prisma.customer.findUniqueOrThrow.mock.calls[0]![0]).toMatchObject({
      where: { id: CUSTOMER_ID },
    });
    const { select } = prisma.customer.findUniqueOrThrow.mock.calls[0]![0] as {
      select: Record<string, unknown>;
    };
    expect(select).not.toHaveProperty('passwordHash');
    expect(prisma.device.count).toHaveBeenCalledWith({
      where: { customerId: CUSTOMER_ID, revokedAt: null },
    });
    expect(prisma.device.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: DEVICE_ID },
      select: { name: true },
    });
  });

  it('reads the 5 latest completed orders with a payment date', async () => {
    const { service, prisma } = setup();

    await service.account(CTX);

    expect(ACCOUNT_RENEWALS_LIMIT).toBe(5);
    expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.order.findMany.mock.calls[0]![0]).toMatchObject({
      where: { customerId: CUSTOMER_ID, status: 'COMPLETED', paidAt: { not: null } },
      orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
    });
  });

  it('answers TRIAL for a trial customer', async () => {
    const { service } = setup({ customer: customerRow({ isTrial: true, plan: null }) });

    const account = await service.account(CTX);

    expect(account.status).toBe(LicenseStatus.TRIAL);
    expect(account.planName).toBeNull();
  });

  it('answers nulls and PENDING_PAYMENT for a customer not activated yet', async () => {
    const { service } = setup({
      customer: customerRow({ firstActivatedAt: null, expiresAt: null, plan: null }),
      used: 0,
    });

    const account = await service.account(CTX);

    expect(account).toMatchObject({
      planName: null,
      firstActivatedAt: null,
      expiresAt: null,
      daysLeft: null,
      status: LicenseStatus.PENDING_PAYMENT,
      devices: { used: 0, max: 2, currentName: 'M1' },
      renewals: [],
    });
  });

  it('counts days left in VN time and answers EXPIRED with negative days', async () => {
    const { service } = setup({ customer: customerRow({ expiresAt: endOfVnDayPlus(-3) }) });

    const account = await service.account(CTX);

    expect(account.daysLeft).toBe(-3);
    expect(account.status).toBe(LicenseStatus.EXPIRED);
  });

  it('never answers UPDATE_REQUIRED and keeps LOCKED / DELETED of the customer', async () => {
    const locked = await setup({ customer: customerRow({ locked: true }) }).service.account(CTX);
    const deleted = await setup({ customer: customerRow({ deletedAt: NOW }) }).service.account(CTX);

    expect(locked.status).toBe(LicenseStatus.LOCKED);
    expect(deleted.status).toBe(LicenseStatus.DELETED);
  });

  it('keeps null phone and zalo of the owner', async () => {
    const { service } = setup({
      customer: customerRow({ owner: { fullName: 'B', phone: null, zalo: null } as never }),
    });

    expect((await service.account(CTX)).support).toEqual({ name: 'B', phone: null, zalo: null });
  });
});

describe('ClientAccountService.renewalInfo', () => {
  it('builds the VietQR of the default plan with "GH " + code and returns every key in order', async () => {
    const { service, prisma, vietQr } = setup();

    const info = await service.renewalInfo(CTX);

    expect(Object.keys(info)).toEqual([
      'plans',
      'bank',
      'transferContent',
      'defaultPlanId',
      'qrPngBase64',
      'qrPayload',
      'support',
    ]);
    expect(info).toEqual({
      plans: [
        {
          id: P1.id,
          name: 'Gói tháng',
          description: 'Dùng 1 tháng',
          durationValue: 1,
          durationUnit: 'MONTH',
          price: 200_000,
          maxDevices: 1,
        },
        {
          id: P2.id,
          name: 'Gói năm',
          description: null,
          durationValue: 1,
          durationUnit: 'YEAR',
          price: 2_000_000,
          maxDevices: 2,
        },
      ],
      bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
      transferContent: 'GH KH000123',
      defaultPlanId: P1.id,
      qrPngBase64: PNG.toString('base64'),
      qrPayload: 'QR-PAYLOAD',
      support: SUPPORT,
    });
    expect(Object.keys(info.plans[0]!)).toEqual([
      'id',
      'name',
      'description',
      'durationValue',
      'durationUnit',
      'price',
      'maxDevices',
    ]);
    expect(info.qrPngBase64).not.toMatch(/^data:/);
    expect(vietQr.buildPayload).toHaveBeenCalledTimes(1);
    expect(vietQr.buildPayload).toHaveBeenCalledWith({
      bin: '970436',
      accountNo: '0123456789',
      amount: 200_000,
      content: 'GH KH000123',
    });
    expect(vietQr.renderPng).toHaveBeenCalledWith('QR-PAYLOAD');
    expect(prisma.plan.findMany.mock.calls[0]![0]).toMatchObject({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(prisma.customer.findUniqueOrThrow.mock.calls[0]![0]).toMatchObject({
      where: { id: CUSTOMER_ID },
    });
  });

  it.each([
    ['the BIN', { ...BANK, bin: '' }],
    ['the account number', { ...BANK, accountNo: '' }],
  ])('answers bank and QR null without %s, keeping plans and support', async (_l, bank) => {
    const { service, vietQr } = setup({ bank });

    const info = await service.renewalInfo(CTX);

    expect(info).toMatchObject({
      bank: null,
      transferContent: 'GH KH000123',
      defaultPlanId: null,
      qrPngBase64: null,
      qrPayload: null,
      support: SUPPORT,
    });
    expect(info.plans.map((p) => p.id)).toEqual([P1.id, P2.id]);
    expect(vietQr.buildPayload).not.toHaveBeenCalled();
    expect(vietQr.renderPng).not.toHaveBeenCalled();
  });

  it('answers QR null with the bank when no default plan is on sale', async () => {
    // Gói mặc định ngừng bán / xóa mềm không có trong danh sách gói đang bán.
    const { service, vietQr } = setup({ plans: [{ ...P2 }] });

    const info = await service.renewalInfo(CTX);

    expect(info).toMatchObject({
      bank: { bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY ABC' },
      defaultPlanId: null,
      qrPngBase64: null,
      qrPayload: null,
    });
    expect(info.plans.map((p) => p.id)).toEqual([P2.id]);
    expect(vietQr.buildPayload).not.toHaveBeenCalled();
  });
});

describe('ClientAccountService.meta', () => {
  it('answers the company contact with a null logoUrl when there is no logo', async () => {
    const meta = await setup().service.meta();

    expect(Object.keys(meta)).toEqual(['supportPhone', 'supportZalo', 'companyName', 'logoUrl']);
    expect(meta).toEqual({
      supportPhone: '028 1234 5678',
      supportZalo: '0901',
      companyName: 'Công ty ABC',
      logoUrl: null,
    });
  });

  it('answers /api/client/logo once a logo is saved', async () => {
    const meta = await setup({
      company: { ...COMPANY, logoKey: 'logos/abc.png' },
    }).service.meta();

    expect(CLIENT_LOGO_URL).toBe('/api/client/logo');
    expect(meta.logoUrl).toBe('/api/client/logo');
  });

  it('reads the logo through SettingsService.readCompanyLogo', async () => {
    const { service, settings } = setup();

    await expect(service.logo()).resolves.toEqual({ data: PNG, contentType: 'image/png' });
    expect(settings.readCompanyLogo).toHaveBeenCalledTimes(1);
  });
});
