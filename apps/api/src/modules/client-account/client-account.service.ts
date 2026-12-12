import { Inject, Injectable } from '@nestjs/common';
import {
  type ClientAccount,
  type ClientAccountStatus,
  type ClientMeta,
  type ClientRenewalInfo,
  type ClientRenewalPlan,
  type ClientSupportContact,
  OrderStatus,
} from '@license-system/shared';
import type { ClientSessionContext } from '../../common/auth/client-request';
import { CLOCK, type Clock } from '../../common/time/clock';
import { daysLeft } from '../../common/time/vnTime';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type LicenseCustomer, licenseStatus } from '../license/license-payload';
import { type CompanyLogo, SettingsService } from '../settings/settings.service';
import { VietQrService } from '../vietqr/vietqr.service';

/** `logoUrl` của `GET /meta`: đường dẫn tương đối, phần mềm ghép với địa chỉ API. */
export const CLIENT_LOGO_URL = '/api/client/logo';

/** Tiền tố nội dung chuyển khoản gia hạn: `"GH " + mã khách` (FR-70). */
export const RENEWAL_TRANSFER_PREFIX = 'GH ';

/** Số đơn hoàn tất mới nhất trong `renewals` của `GET /account`. */
export const ACCOUNT_RENEWALS_LIMIT = 5;

/**
 * Thứ tự hiển thị gói: chép từ `PLAN_ORDER` của `modules/plans/plans.service.ts` (không export; không
 * sửa file của Epic 2): `sortOrder` tăng, rồi `createdAt`, `id` để thứ tự luôn xác định.
 */
const PLAN_ORDER: Prisma.PlanOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** Người phụ trách của khách: liên hệ hỗ trợ. */
const SUPPORT_SELECT = {
  owner: { select: { fullName: true, phone: true, zalo: true } },
} as const satisfies Prisma.CustomerSelect;

type SupportRow = Prisma.CustomerGetPayload<{ select: typeof SUPPORT_SELECT }>;

/**
 * Trạng thái ở `GET /account`: như envelope (architecture 8.1) nhưng không xét phiên bản app
 * (Assumption của Story 3.6), nên không bao giờ `UPDATE_REQUIRED`.
 */
export function accountStatus(
  customer: Pick<LicenseCustomer, 'deletedAt' | 'locked' | 'expiresAt' | 'isTrial'>,
  now: Date,
): ClientAccountStatus {
  return licenseStatus(customer, now, false) as ClientAccountStatus;
}

function supportOf({ owner }: SupportRow): ClientSupportContact {
  return { name: owner.fullName, phone: owner.phone, zalo: owner.zalo };
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/**
 * Dữ liệu cho màn hình phần mềm (Story 3.6, architecture 7.2): tài khoản và gia hạn theo phiên đã qua
 * `ClientSessionGuard` (chỉ khách của phiên, không nhận id từ request); meta và logo công khai. Chỉ
 * đọc: không ghi DB, không ghi nhật ký.
 */
@Injectable()
export class ClientAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly vietQr: VietQrService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `GET /account` (FR-69, UX 4.4). Khách đọc kể cả đã khóa / xóa mềm (guard cho qua; `status` là
   * `LOCKED` / `DELETED`). `daysLeft` theo giờ VN, null khi chưa kích hoạt. `devices.used` đếm máy
   * chưa thu hồi; `currentName` là máy của phiên. `renewals` là tối đa 5 đơn `COMPLETED` có ngày thu
   * tiền, mới nhất trước (`paidAt`, rồi `createdAt`, `id` giảm dần).
   */
  async account(ctx: ClientSessionContext): Promise<ClientAccount> {
    const now = this.clock.now();
    const [customer, used, device, orders] = await Promise.all([
      this.prisma.customer.findUniqueOrThrow({
        where: { id: ctx.customerId },
        select: {
          fullName: true,
          code: true,
          username: true,
          firstActivatedAt: true,
          expiresAt: true,
          deletedAt: true,
          locked: true,
          isTrial: true,
          maxDevices: true,
          plan: { select: { name: true } },
          ...SUPPORT_SELECT,
        },
      }),
      this.prisma.device.count({ where: { customerId: ctx.customerId, revokedAt: null } }),
      this.prisma.device.findUniqueOrThrow({
        where: { id: ctx.deviceId },
        select: { name: true },
      }),
      this.prisma.order.findMany({
        where: { customerId: ctx.customerId, status: OrderStatus.COMPLETED, paidAt: { not: null } },
        orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: ACCOUNT_RENEWALS_LIMIT,
        select: {
          paidAt: true,
          durationValue: true,
          durationUnit: true,
          amountDue: true,
          amountReceived: true,
          newExpiresAt: true,
          plan: { select: { name: true } },
        },
      }),
    ]);

    return {
      fullName: customer.fullName,
      code: customer.code,
      username: customer.username,
      planName: customer.plan?.name ?? null,
      firstActivatedAt: isoOrNull(customer.firstActivatedAt),
      expiresAt: isoOrNull(customer.expiresAt),
      daysLeft: customer.expiresAt === null ? null : daysLeft(customer.expiresAt, now),
      status: accountStatus(customer, now),
      devices: { used, max: customer.maxDevices, currentName: device.name },
      renewals: orders.map((order) => ({
        // `paidAt: { not: null }` ở truy vấn.
        paidAt: order.paidAt!.toISOString(),
        planName: order.plan?.name ?? null,
        durationValue: order.durationValue,
        durationUnit: order.durationUnit,
        amount: order.amountReceived ?? order.amountDue,
        newExpiresAt: isoOrNull(order.newExpiresAt),
      })),
      support: supportOf(customer),
    };
  }

  /**
   * `GET /renewal-info` (FR-70, UX 4.5). Luôn 200 (Open question (a) của Story 3.6):
   * - `plans`: gói đang bán (`isActive`, chưa xóa mềm) theo thứ tự sắp xếp của gói.
   * - Ngân hàng "đã cấu hình" khi có cả BIN lẫn số tài khoản (như `OrderPaymentService`); thiếu thì
   *   `bank` null.
   * - Gói mặc định khi gia hạn chỉ tính khi nằm trong `plans` (ngừng bán / xóa mềm coi như không có).
   *   Có ngân hàng và gói mặc định thì `qrPayload` là VietQR của giá gói đó, nội dung
   *   `transferContent` (`VietQrService`, architecture 6.5), `qrPngBase64` là ảnh PNG base64 thuần;
   *   thiếu một trong hai thì `defaultPlanId`, `qrPngBase64`, `qrPayload` null.
   */
  async renewalInfo(ctx: ClientSessionContext): Promise<ClientRenewalInfo> {
    const [bank, plans, customer] = await Promise.all([
      this.settings.get('bank'),
      this.prisma.plan.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: PLAN_ORDER,
        select: {
          id: true,
          name: true,
          description: true,
          durationValue: true,
          durationUnit: true,
          price: true,
          maxDevices: true,
          isDefaultRenewal: true,
        },
      }),
      this.prisma.customer.findUniqueOrThrow({
        where: { id: ctx.customerId },
        select: { code: true, ...SUPPORT_SELECT },
      }),
    ]);

    const bankReady = bank.bin !== '' && bank.accountNo !== '';
    const transferContent = RENEWAL_TRANSFER_PREFIX + customer.code;
    const defaultPlan = bankReady ? (plans.find((plan) => plan.isDefaultRenewal) ?? null) : null;
    const qrPayload =
      defaultPlan === null
        ? null
        : this.vietQr.buildPayload({
            bin: bank.bin,
            accountNo: bank.accountNo,
            amount: defaultPlan.price,
            content: transferContent,
          });
    const qrPngBase64 =
      qrPayload === null ? null : (await this.vietQr.renderPng(qrPayload)).toString('base64');

    return {
      plans: plans.map((plan): ClientRenewalPlan => ({
        id: plan.id,
        name: plan.name,
        description: plan.description,
        durationValue: plan.durationValue,
        durationUnit: plan.durationUnit,
        price: plan.price,
        maxDevices: plan.maxDevices,
      })),
      bank: bankReady
        ? { bankName: bank.bankName, accountNo: bank.accountNo, accountName: bank.accountName }
        : null,
      transferContent,
      defaultPlanId: defaultPlan?.id ?? null,
      qrPngBase64,
      qrPayload,
      support: supportOf(customer),
    };
  }

  /**
   * `GET /meta` (công khai, FR-130, UX 4.2): SĐT, Zalo, tên công ty như đã lưu; `logoUrl` là
   * `CLIENT_LOGO_URL` khi đã có logo, null khi chưa.
   */
  async meta(): Promise<ClientMeta> {
    const company = await this.settings.get('company');
    return {
      supportPhone: company.phone,
      supportZalo: company.zalo,
      companyName: company.name,
      logoUrl: company.logoKey ? CLIENT_LOGO_URL : null,
    };
  }

  /** `GET /logo` (công khai): logo công ty như `GET /settings/company/logo`; chưa có thì 404. */
  logo(): Promise<CompanyLogo> {
    return this.settings.readCompanyLogo();
  }
}
