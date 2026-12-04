/**
 * Giá trị mặc định của mọi khóa Setting (architecture mục 5, "Khóa Setting"). Khóa DB là tên nhóm.
 * Schema Zod và API đọc / ghi cấu hình làm ở Story 1.9.
 */
export const SETTING_GROUPS = ['company', 'bank', 'license', 'smtp', 'app'] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];

export interface CompanySettings {
  name: string;
  address: string;
  phone: string;
  zalo: string;
  /** Khóa file logo trong FileStorage; null = chưa có logo. */
  logoKey: string | null;
}

export interface BankSettings {
  /** Mã BIN ngân hàng (VietQR). */
  bin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
}

export type SessionPolicy = 'KICK_OLD' | 'REJECT_NEW';

/** Tham số license (FR-132). */
export interface LicenseSettings {
  warnDays: number;
  trialDays: number;
  offlineGraceHours: number;
  heartbeatIntervalMinutes: number;
  sessionPolicy: SessionPolicy;
  defaultMaxDevices: number;
  requireReceiptImage: boolean;
  transferCodePrefix: string;
}

export interface SmtpSettings {
  host: string;
  port: number;
  user: string;
  /** Lưu dạng mã hóa AES-256-GCM `iv:tag:ciphertext`; mã hóa / giải mã thuộc Story 1.9. */
  pass: string;
  from: string;
}

export interface AppSettings {
  /** null = chưa đặt, không ép cập nhật. */
  latestVersion: string | null;
  minSupportedVersion: string | null;
}

export interface SettingValues {
  company: CompanySettings;
  bank: BankSettings;
  license: LicenseSettings;
  smtp: SmtpSettings;
  app: AppSettings;
}

export const SETTING_DEFAULTS: { readonly [G in SettingGroup]: Readonly<SettingValues[G]> } =
  Object.freeze({
    company: Object.freeze({ name: '', address: '', phone: '', zalo: '', logoKey: null }),
    bank: Object.freeze({ bin: '', bankName: '', accountNo: '', accountName: '' }),
    license: Object.freeze({
      warnDays: 2,
      trialDays: 3,
      offlineGraceHours: 24,
      heartbeatIntervalMinutes: 5,
      sessionPolicy: 'KICK_OLD',
      defaultMaxDevices: 1,
      requireReceiptImage: false,
      transferCodePrefix: 'LIC',
    }),
    smtp: Object.freeze({ host: '', port: 587, user: '', pass: '', from: '' }),
    app: Object.freeze({ latestVersion: null, minSupportedVersion: null }),
  });
