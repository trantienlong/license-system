import type { AddressInfo } from 'node:net';
import {
  AuditAction,
  type AuditLogItem,
  CustomerStatus,
  type CustomerCreateResult,
  DurationUnit,
  ErrorCode,
  type OrderItem,
  type OrderPaymentInfo,
  type Paginated,
  type PlanItem,
  type StaffItem,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { computeNewExpiry } from '../src/common/time/vnTime';
import { AdminRole, type AdminUser } from '../src/generated/prisma/client';
import { LicenseSigner } from '../src/modules/license/license-signer';
import { VietQrService, crc16CcittFalse } from '../src/modules/vietqr/vietqr.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TEST_PASSWORD, createAdminUser } from './support/admin-users';
import { nextClientIp } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { decodeLicense, verifyEnvelope } from './support/license-envelope';
import { decodeQrPng } from './support/qr-image';
import { type ReferenceClient, createReferenceClient } from './support/reference-client';

/*
 * Kịch bản toàn trình H1–H3 của PRD mục 4 (Story 7.4 TCCN 1): Admin dựng ngân hàng, gói và nhân
 * viên; nhân viên bán, lấy QR và xác nhận thu; client tham chiếu của Story 4.1 (`LicenseClient`,
 * `fetch` thật tới app đang `listen`) đăng nhập, bị khóa ở heartbeat, được mở khóa, hết hạn khi
 * đồng hồ server qua hạn, rồi được gia hạn. Mọi thay đổi đi qua API thật; các bước `it` chạy theo
 * thứ tự và dùng chung trạng thái. Đồng hồ server là `FakeClock`, chỉ tiến; client đọc cùng đồng hồ.
 */

const ADMIN_URL = '/api/admin';
const LOGIN_URL = `${ADMIN_URL}/auth/login`;
const CUSTOMERS_URL = `${ADMIN_URL}/customers`;
const ORDERS_URL = `${ADMIN_URL}/orders`;

/** 10/03/2027 10:00 giờ VN. */
const NOW = new Date('2027-03-10T03:00:00.000Z');
/** 10/04/2027 23:59:59 giờ VN: hôm nay + 1 tháng (khách chưa kích hoạt). */
const FIRST_EXPIRY = '2027-04-10T16:59:59.000Z';
/** 13/04/2027 01:30 giờ VN (vẫn là 12/04 theo UTC): khách đã hết hạn từ 11/04. */
const PAST_EXPIRY = new Date('2027-04-12T18:30:00.000Z');
/** 13/05/2027 23:59:59 giờ VN: hôm nay theo giờ VN (13/04) + 1 tháng. Ngày UTC sẽ cho 12/05. */
const RENEWED_EXPIRY = '2027-05-13T16:59:59.000Z';

const ADMIN_USERNAME = 'admin.nghiemthu';
const STAFF = { fullName: 'Nhân viên bán hàng', username: 'nv.banhang' };
const STAFF_TEMP_PASSWORD = 'Mat-khau-tam-123';
const STAFF_PASSWORD = 'Mat-khau-moi-456';
const CUSTOMER = { fullName: 'Khách nghiệm thu', username: 'khach.nghiemthu' };
const CUSTOMER_PASSWORD = 'Khach-nghiem-thu-1';
const BANK = { bin: '970436', accountNo: '0123456789', accountName: 'CONG TY ABC' };
const PLAN = {
  name: 'Gói 1 tháng',
  durationValue: 1,
  durationUnit: 'MONTH',
  price: 300_000,
  maxDevices: 1,
  isDefaultRenewal: true,
} as const;
const PAYMENT = { amountReceived: 300_000, paymentMethod: 'BANK_TRANSFER' } as const;
const LOCK_REASON = 'Chưa thanh toán phí duy trì';
const HEARTBEAT_MS = 300_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Các trường EMVCo cấp một của chuỗi VietQR: `ID(2) + LEN(2) + VALUE`. */
function tlvFields(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  let index = 0;
  while (index < text.length) {
    const id = text.slice(index, index + 2);
    const length = Number(text.slice(index + 2, index + 4));
    fields.set(id, text.slice(index + 4, index + 4 + length));
    index += 4 + length;
  }
  return fields;
}

describe('Acceptance journey H1–H3 with the reference client (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let clock: FakeClock;
  let publicKeys: Record<string, string>;
  let rc: ReferenceClient;
  let admin: AdminUser;
  let adminToken: string;
  let staffToken: string;
  let staff: StaffItem;
  let plan: PlanItem;
  let customer: CustomerCreateResult;
  let firstOrder: OrderItem;
  let renewalOrder: OrderItem;

  beforeAll(async () => {
    clock = new FakeClock(NOW);
    app = await createTestApp({ clock });
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const { port } = app.getHttpServer().address() as AddressInfo;
    const key = app.get(LicenseSigner).publicKey();
    publicKeys = { [key.kid]: key.publicKey };
    rc = createReferenceClient({ origin: `http://127.0.0.1:${port}`, clock, publicKeys });
    // DB e2e trống: Admin đầu tiên (như CLI `seed-admin`, không bị buộc đổi mật khẩu).
    admin = await createAdminUser(prisma, {
      username: ADMIN_USERNAME,
      role: AdminRole.ADMIN,
      fullName: 'Quản trị viên',
    });
  });

  afterAll(async () => {
    rc?.client.stopHeartbeat();
    await app?.close();
  });

  const server = () => app.getHttpServer();
  const as = (token: string) => {
    const send = (method: 'get' | 'post' | 'put') => (url: string) =>
      request(server())
        [method](url)
        .set('X-Forwarded-For', nextClientIp())
        .set('Authorization', `Bearer ${token}`);
    return { get: send('get'), post: send('post'), put: send('put') };
  };
  const asAdmin = () => as(adminToken);
  const asStaff = () => as(staffToken);

  /** Đăng nhập web admin thật, trả access token (hết hạn theo `FakeClock` sau 15 phút). */
  async function signIn(username: string, password: string): Promise<string> {
    const res = await request(server())
      .post(LOGIN_URL)
      .set('X-Forwarded-For', nextClientIp())
      .send({ username, password });
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.objectContaining({ accessToken: expect.any(String) as string }) as object,
    });
    return (res.body as { accessToken: string }).accessToken;
  }

  /** Envelope gần nhất mà client nhận: kid `k1`, chữ ký đúng (`node:crypto`), trả payload. */
  function verifiedPayload(): Record<string, unknown> {
    const envelope = rc.lastEnvelope();
    expect(envelope.kid).toBe('k1');
    expect(verifyEnvelope(envelope, publicKeys)).toBe(true);
    return decodeLicense(envelope);
  }

  const lastCall = () => rc.calls.at(-1);

  it('H1: the Admin sets up the bank and the default renewal plan, then creates a staff who changes the forced password', async () => {
    adminToken = await signIn(ADMIN_USERNAME, TEST_PASSWORD);

    await asAdmin().put(`${ADMIN_URL}/settings/bank`).send(BANK).expect(200);
    const planRes = await asAdmin().post(`${ADMIN_URL}/plans`).send(PLAN).expect(201);
    plan = planRes.body as PlanItem;
    expect(plan).toMatchObject({ ...PLAN, isActive: true });

    const staffRes = await asAdmin()
      .post(`${ADMIN_URL}/staff`)
      .send({ ...STAFF, password: STAFF_TEMP_PASSWORD })
      .expect(201);
    staff = staffRes.body as StaffItem;
    expect(staff).toMatchObject({ ...STAFF, isActive: true });

    staffToken = await signIn(STAFF.username, STAFF_TEMP_PASSWORD);
    const blocked = await asStaff().get(CUSTOMERS_URL);
    expect({
      status: blocked.status,
      code: (blocked.body as { error: { code: string } }).error.code,
    }).toEqual({ status: 403, code: ErrorCode.MUST_CHANGE_PASSWORD });

    await asStaff()
      .post(`${ADMIN_URL}/auth/change-password`)
      .send({ currentPassword: STAFF_TEMP_PASSWORD, newPassword: STAFF_PASSWORD })
      .expect(200);
    await asStaff().get(CUSTOMERS_URL).expect(200);
  });

  it('H1: the staff creates a customer waiting for payment with its pending NEW order', async () => {
    const res = await asStaff()
      .post(CUSTOMERS_URL)
      .send({
        ...CUSTOMER,
        password: CUSTOMER_PASSWORD,
        activation: 'PENDING',
        order: { planId: plan.id },
      });
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 201,
      body: expect.anything(),
    });
    customer = res.body as CustomerCreateResult;
    expect(customer).toMatchObject({
      ...CUSTOMER,
      status: CustomerStatus.PENDING_PAYMENT,
      expiresAt: null,
    });
    firstOrder = customer.order!;
    expect(firstOrder).toMatchObject({
      customerId: customer.id,
      type: 'NEW',
      status: 'PENDING',
      planId: plan.id,
      amountDue: 300_000,
      createdById: staff.id,
    });
    expect(firstOrder.transferCode).toMatch(/^LIC/);
  });

  it('H1: serves the QR of the order as a PNG whose VietQR has the amount due and the transfer code', async () => {
    const res = await asStaff()
      .get(`${ORDERS_URL}/${firstOrder.id}/qr.png`)
      .buffer(true)
      .expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    const png = res.body as Buffer;
    expect(png.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);

    const text = decodeQrPng(png).text;
    expect(text).toBe(
      app.get(VietQrService).buildPayload({
        bin: BANK.bin,
        accountNo: BANK.accountNo,
        amount: firstOrder.amountDue,
        content: firstOrder.transferCode,
      }),
    );
    const fields = tlvFields(text!);
    expect(fields.get('54')).toBe(String(firstOrder.amountDue));
    expect(tlvFields(fields.get('62')!).get('08')).toBe(firstOrder.transferCode);
    expect(fields.get('63')).toBe(crc16CcittFalse(text!.slice(0, -4)));

    const info = await asStaff().get(`${ORDERS_URL}/${firstOrder.id}/payment-info`).expect(200);
    expect(info.body as OrderPaymentInfo).toStrictEqual({
      orderId: firstOrder.id,
      transferCode: firstOrder.transferCode,
      amountDue: 300_000,
      bank: { bankName: 'Vietcombank', accountNo: BANK.accountNo, accountName: BANK.accountName },
    });
  }, 30_000);

  it('H1: the staff confirms the payment and the customer runs until 10/04 23:59:59 VN', async () => {
    const res = await asStaff().post(`${ORDERS_URL}/${firstOrder.id}/confirm`).send(PAYMENT);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.objectContaining({
        id: firstOrder.id,
        status: 'COMPLETED',
        amountReceived: 300_000,
        prevExpiresAt: null,
        newExpiresAt: FIRST_EXPIRY,
        confirmedById: staff.id,
      }) as object,
    });
    expect(computeNewExpiry(null, NOW, 1, DurationUnit.MONTH).toISOString()).toBe(FIRST_EXPIRY);
  });

  it('H1, H3: the reference client logs in and its gate opens ACTIVE with a verified envelope', async () => {
    const login = await rc.client.login(CUSTOMER.username, CUSTOMER_PASSWORD);
    expect(login).toMatchObject({
      mustChangePassword: false,
      state: { type: 'open', status: 'ACTIVE', offline: false, expiresAt: FIRST_EXPIRY },
    });

    const state = await rc.client.gate();
    expect(state).toMatchObject({
      type: 'open',
      status: 'ACTIVE',
      offline: false,
      expiresAt: FIRST_EXPIRY,
      heartbeatSec: HEARTBEAT_MS / 1000,
    });
    expect(rc.calls.map(({ path, status }) => [path, status])).toEqual([
      ['/api/client/auth/login', 200],
      ['/api/client/license/check', 200],
    ]);
    expect(verifiedPayload()).toMatchObject({
      status: 'ACTIVE',
      customerId: customer.id,
      expiresAt: FIRST_EXPIRY,
      serverTime: NOW.toISOString(),
    });

    // Như app thật: gate mở thì bật heartbeat (một hẹn 300 s đang chờ).
    await rc.client.startHeartbeat();
    expect(rc.pendingHeartbeats()).toBe(1);
  });

  it('H3: the Admin locks the customer and the next heartbeat blocks the client at once with the reason', async () => {
    const res = await asAdmin()
      .post(`${CUSTOMERS_URL}/${customer.id}/lock`)
      .send({ reason: LOCK_REASON })
      .expect(200);
    expect(res.body).toMatchObject({ status: CustomerStatus.LOCKED, lockedReason: LOCK_REASON });

    const state = await rc.fireHeartbeat();
    expect(state).toEqual({ type: 'locked', status: 'LOCKED', reason: LOCK_REASON });
    expect(lastCall()).toMatchObject({ path: '/api/client/license/heartbeat', status: 200 });
    expect(verifiedPayload()).toMatchObject({ status: 'LOCKED', reason: LOCK_REASON });
    // Trạng thái chặn: heartbeat tự tắt, không hẹn lượt mới.
    expect(rc.pendingHeartbeats()).toBe(0);
  });

  it('H3: the Admin unlocks the customer and the gate opens ACTIVE again', async () => {
    await asAdmin().post(`${CUSTOMERS_URL}/${customer.id}/unlock`).expect(200);

    const state = await rc.client.gate();
    expect(state).toMatchObject({
      type: 'open',
      status: 'ACTIVE',
      offline: false,
      expiresAt: FIRST_EXPIRY,
    });
    expect(lastCall()).toMatchObject({ path: '/api/client/license/check', status: 200 });
    expect(verifiedPayload()).toMatchObject({ status: 'ACTIVE', reason: null });

    await rc.client.startHeartbeat();
    expect(rc.pendingHeartbeats()).toBe(1);
  });

  it('H3: once the server clock passes the expiry, the heartbeat and the gate give EXPIRED and the renewal info offers the default plan', async () => {
    const state = await rc.fireHeartbeat({ at: PAST_EXPIRY });
    const expired = { type: 'expired', status: 'EXPIRED', expiresAt: FIRST_EXPIRY };
    expect(state).toEqual(expired);
    expect(lastCall()).toMatchObject({ path: '/api/client/license/heartbeat', status: 200 });
    expect(rc.pendingHeartbeats()).toBe(0);

    expect(await rc.client.gate()).toEqual(expired);
    expect(verifiedPayload()).toMatchObject({
      status: 'EXPIRED',
      expiresAt: FIRST_EXPIRY,
      serverTime: PAST_EXPIRY.toISOString(),
    });

    const renewal = await rc.client.getRenewalInfo();
    expect(renewal).toMatchObject({
      defaultPlanId: plan.id,
      bank: { bankName: 'Vietcombank', accountNo: BANK.accountNo, accountName: BANK.accountName },
    });
    expect(renewal.plans.map((item) => item.id)).toEqual([plan.id]);
  });

  it('H2: the staff renews with the default plan and the client opens ACTIVE until today VN + 1 month', async () => {
    // Access token của web admin hết hạn theo `FakeClock` (15 phút): đăng nhập lại.
    await asStaff().get(CUSTOMERS_URL).expect(401);
    staffToken = await signIn(STAFF.username, STAFF_PASSWORD);
    adminToken = await signIn(ADMIN_USERNAME, TEST_PASSWORD);

    const created = await asStaff()
      .post(ORDERS_URL)
      .send({ customerId: customer.id, planId: plan.id })
      .expect(201);
    renewalOrder = created.body as OrderItem;
    expect(renewalOrder).toMatchObject({
      customerId: customer.id,
      type: 'RENEWAL',
      status: 'PENDING',
      planId: plan.id,
      amountDue: 300_000,
    });

    const res = await asStaff().post(`${ORDERS_URL}/${renewalOrder.id}/confirm`).send(PAYMENT);
    expect({ status: res.status, body: res.body as unknown }).toEqual({
      status: 200,
      body: expect.objectContaining({
        id: renewalOrder.id,
        status: 'COMPLETED',
        prevExpiresAt: FIRST_EXPIRY,
        newExpiresAt: RENEWED_EXPIRY,
      }) as object,
    });
    expect(
      computeNewExpiry(new Date(FIRST_EXPIRY), PAST_EXPIRY, 1, DurationUnit.MONTH).toISOString(),
    ).toBe(RENEWED_EXPIRY);

    const state = await rc.client.gate();
    expect(state).toMatchObject({
      type: 'open',
      status: 'ACTIVE',
      offline: false,
      expiresAt: RENEWED_EXPIRY,
    });
    expect(verifiedPayload()).toMatchObject({ status: 'ACTIVE', expiresAt: RENEWED_EXPIRY });
    expect(rc.states.map((item) => item.type)).toEqual([
      'open', // login
      'open', // gate
      'locked', // heartbeat sau khi khóa
      'open', // gate sau khi mở khóa
      'expired', // heartbeat qua hạn
      'expired', // gate qua hạn
      'open', // gate sau khi gia hạn
    ]);
  });

  it('H1–H3: the audit log holds every Admin and staff operation of the journey, in order', async () => {
    const res = await asAdmin().get(`${ADMIN_URL}/audit-logs`).query({ pageSize: 100 }).expect(200);
    const { items } = res.body as Paginated<AuditLogItem>;
    expect(
      [...items].reverse().map(({ action, actorId, entityId }) => [action, actorId, entityId]),
    ).toEqual([
      [AuditAction.SETTINGS_UPDATE, admin.id, 'bank'],
      [AuditAction.PLAN_CREATE, admin.id, plan.id],
      [AuditAction.STAFF_CREATE, admin.id, staff.id],
      [AuditAction.PASSWORD_CHANGE, staff.id, staff.id],
      [AuditAction.CUSTOMER_CREATE, staff.id, customer.id],
      [AuditAction.ORDER_CREATE, staff.id, firstOrder.id],
      [AuditAction.ORDER_CONFIRM, staff.id, firstOrder.id],
      [AuditAction.CUSTOMER_LOCK, admin.id, customer.id],
      [AuditAction.CUSTOMER_UNLOCK, admin.id, customer.id],
      [AuditAction.ORDER_CREATE, staff.id, renewalOrder.id],
      [AuditAction.ORDER_CONFIRM, staff.id, renewalOrder.id],
    ]);
  });
});
