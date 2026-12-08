import {
  type BankSettings,
  type CompanySettings,
  DEFAULT_WARN_DAYS,
  type LicenseSettings,
  SessionPolicy,
  type SmtpSettings,
} from '@license-system/shared';

/**
 * Giá trị mặc định của mọi khóa Setting (architecture mục 5, "Khóa Setting"). Khóa DB là tên nhóm.
 * Kiểu của bốn nhóm sửa được và schema Zod của chúng nằm ở `packages/shared` (Story 1.9).
 */
export const SETTING_GROUPS = ['company', 'bank', 'license', 'smtp', 'app'] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];

export type { BankSettings, CompanySettings, LicenseSettings, SmtpSettings };

export interface AppSettings {
  /** null = chưa đặt, không ép cập nhật. */
  latestVersion: string | null;
  minSupportedVersion: string | null;
}

/**
 * Giá trị đã lưu của từng nhóm. Khác dạng API trả về ở một chỗ: `smtp.pass` là bản mã hóa
 * AES-256-GCM `iv:tag:ciphertext` (`secret-box.ts`), `''` khi chưa có mật khẩu.
 */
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
      warnDays: DEFAULT_WARN_DAYS,
      trialDays: 3,
      offlineGraceHours: 24,
      heartbeatIntervalMinutes: 5,
      sessionPolicy: SessionPolicy.KICK_OLD,
      defaultMaxDevices: 1,
      requireReceiptImage: false,
      transferCodePrefix: 'LIC',
    }),
    smtp: Object.freeze({ host: '', port: 587, user: '', pass: '', from: '' }),
    app: Object.freeze({ latestVersion: null, minSupportedVersion: null }),
  });
