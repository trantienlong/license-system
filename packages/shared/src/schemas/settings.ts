import { z } from 'zod';
import { SessionPolicy } from '../enums';
import { PHONE_PATTERN, PHONE_PATTERN_MESSAGE, trimmedText } from './fields';

/**
 * Cấu hình hệ thống (Story 1.9, FR-130 đến FR-133). Mỗi nhóm có một schema cho body của
 * `PUT /api/admin/settings/{nhóm}`, dùng chung cho form trang Cấu hình. PUT thay cả nhóm: mọi khóa
 * đều bắt buộc, khóa lạ bị bỏ. Thông điệp lỗi viết sẵn ở đây để API và form báo giống nhau.
 */

/** Nhóm cấu hình sửa được qua `/settings/{nhóm}`. Nhóm `app` thuộc Story 3.4. */
export const EDITABLE_SETTING_GROUPS = ['company', 'bank', 'license', 'smtp'] as const;
export type EditableSettingGroup = (typeof EDITABLE_SETTING_GROUPS)[number];

/** Giá trị API trả thay cho mật khẩu SMTP đã lưu. PUT gửi lại đúng chuỗi này thì giữ mật khẩu cũ. */
export const SMTP_PASSWORD_MASK = '••••';

/**
 * Đổi máy chủ (`host`) hoặc tài khoản (`user`) SMTP mà vẫn gửi `SMTP_PASSWORD_MASK` trong khi đã có
 * mật khẩu lưu (Story 7.2, deferred-work mục 2): API trả 400 ở trường `pass`, form bắt nhập lại, để
 * mật khẩu đã lưu không bị gửi tới máy chủ mới.
 */
export const SMTP_PASSWORD_REENTER_MESSAGE =
  'Nhập lại mật khẩu SMTP khi đổi máy chủ hoặc tài khoản.';

/**
 * Cấu hình SMTP gửi lên có phải nhập lại mật khẩu không: đã có mật khẩu lưu (`saved.pass` khác
 * `''`), `pass` gửi lên vẫn là `SMTP_PASSWORD_MASK` và `host` hoặc `user` khác bản đã lưu. So sánh
 * sau khi trim `host` (như schema). API dùng hàm này; form SMTP của web admin
 * (`smtp-card.tsx`) chặt hơn: đổi máy chủ hoặc tài khoản thì cũng không nhận ô mật khẩu rỗng.
 */
export function smtpPasswordReentryRequired(
  input: { host: string; user: string; pass: string },
  saved: { host: string; user: string; pass: string },
): boolean {
  return (
    input.pass === SMTP_PASSWORD_MASK &&
    saved.pass !== '' &&
    (input.host.trim() !== saved.host.trim() || input.user !== saved.user)
  );
}

/** Dung lượng tối đa của file logo: 1 MB. */
export const LOGO_MAX_BYTES = 1_048_576;

/** Loại ảnh logo nhận được. Server kiểm tra bằng magic bytes, không tin `Content-Type`. */
export const LOGO_CONTENT_TYPES = ['image/png', 'image/jpeg'] as const;
export type LogoContentType = (typeof LOGO_CONTENT_TYPES)[number];

/** `warnDays` mặc định (FR-132), cũng là giá trị web admin dùng khi chưa tải được cấu hình. */
export const DEFAULT_WARN_DAYS = 2;

export const LOGO_REQUIRED_MESSAGE = 'Chọn file ảnh logo.';
export const LOGO_TYPE_MESSAGE = 'Logo phải là ảnh PNG hoặc JPEG.';
export const LOGO_TOO_LARGE_MESSAGE = 'Logo tối đa 1 MB.';
export const UNKNOWN_BANK_MESSAGE = 'Ngân hàng không có trong danh sách.';

/** Số nguyên trong `[min, max]`. Một thông điệp cho mọi lỗi (thiếu, không phải số, lẻ, ngoài khoảng). */
function intInRange(label: string, min: number, max: number) {
  const error = `${label} phải là số nguyên từ ${min} đến ${max}.`;
  return z.number({ error }).int({ error }).min(min, { error }).max(max, { error });
}

const BIN_PATTERN = /^\d{6}$/;
const ACCOUNT_NO_PATTERN = /^[0-9A-Za-z]{1,19}$/;
const TRANSFER_CODE_PREFIX_PATTERN = /^[A-Z0-9]{2,10}$/;
const NO_WHITESPACE_PATTERN = /^\S*$/;
const emailSchema = z.email();

/** Body của `PUT /settings/company` (FR-130). `logoKey` chỉ đổi qua endpoint logo. */
export const companySettingsSchema = z.object({
  name: trimmedText('Tên công ty', 200, 1),
  address: trimmedText('Địa chỉ', 500),
  phone: trimmedText('Số điện thoại', 30).regex(PHONE_PATTERN, { error: PHONE_PATTERN_MESSAGE }),
  zalo: trimmedText('Zalo', 100),
});
export type CompanySettingsInput = z.input<typeof companySettingsSchema>;

/** Body của `PUT /settings/bank` (FR-131). Tên ngân hàng server lấy từ danh sách theo `bin`. */
export const bankSettingsSchema = z.object({
  bin: z.string({ error: 'Chọn ngân hàng.' }).regex(BIN_PATTERN, { error: 'Chọn ngân hàng.' }),
  accountNo: z.string({ error: 'Nhập số tài khoản.' }).regex(ACCOUNT_NO_PATTERN, {
    error: 'Số tài khoản gồm 1 đến 19 chữ số hoặc chữ cái không dấu.',
  }),
  accountName: trimmedText('Tên chủ tài khoản', 100, 1),
});
export type BankSettingsInput = z.input<typeof bankSettingsSchema>;

/** Số tiền của QR mẫu trên trang Cấu hình (VND). */
export const VIETQR_PREVIEW_AMOUNT = 10_000;
/** Nội dung chuyển khoản của QR mẫu trên trang Cấu hình. */
export const VIETQR_PREVIEW_CONTENT = 'QR MAU';

/**
 * Query của `GET /vietqr/preview.png` (ADMIN, Story 2.8): ngân hàng và số tài khoản đang nhập trên
 * Card Ngân hàng (chưa lưu), cùng quy tắc với `PUT /settings/bank`. QR mẫu có số tiền
 * `VIETQR_PREVIEW_AMOUNT`, nội dung `VIETQR_PREVIEW_CONTENT`; server không lưu gì.
 */
export const vietQrPreviewQuerySchema = bankSettingsSchema.pick({ bin: true, accountNo: true });
export type VietQrPreviewQueryInput = z.input<typeof vietQrPreviewQuerySchema>;

/** Body của `PUT /settings/license`: tám tham số license của FR-132. */
export const licenseSettingsSchema = z.object({
  warnDays: intInRange('Số ngày cảnh báo trước hạn', 0, 30),
  trialDays: intInRange('Số ngày dùng thử', 1, 90),
  offlineGraceHours: intInRange('Số giờ dùng offline', 0, 720),
  // Tối đa 10 phút: "đang online" là có heartbeat trong 10 phút gần nhất (architecture mục 10).
  heartbeatIntervalMinutes: intInRange('Chu kỳ heartbeat (phút)', 1, 10),
  sessionPolicy: z.enum(SessionPolicy, { error: 'Chọn chính sách phiên đăng nhập.' }),
  defaultMaxDevices: intInRange('Số máy tối đa mặc định', 1, 100),
  requireReceiptImage: z.boolean({ error: 'Chọn bật hoặc tắt.' }),
  transferCodePrefix: z
    .string({ error: 'Nhập tiền tố mã chuyển khoản.' })
    .trim()
    .toUpperCase()
    .regex(TRANSFER_CODE_PREFIX_PATTERN, {
      error: 'Tiền tố mã chuyển khoản gồm 2 đến 10 chữ cái không dấu hoặc chữ số.',
    }),
});
export type LicenseSettingsInput = z.input<typeof licenseSettingsSchema>;

/**
 * Body của `PUT /settings/smtp` (FR-133, không bắt buộc cấu hình). `pass`: gửi `SMTP_PASSWORD_MASK`
 * thì giữ mật khẩu đã lưu (chỉ khi `host` và `user` không đổi, `smtpPasswordReentryRequired`), `''`
 * thì xóa, chuỗi khác là mật khẩu mới. Mật khẩu không bị trim.
 */
export const smtpSettingsSchema = z.object({
  host: trimmedText('Máy chủ SMTP', 255).regex(NO_WHITESPACE_PATTERN, {
    error: 'Máy chủ SMTP không được chứa khoảng trắng.',
  }),
  port: intInRange('Cổng SMTP', 1, 65535),
  user: z
    .string({ error: 'Tên đăng nhập SMTP phải là chuỗi ký tự.' })
    .max(255, { error: 'Tên đăng nhập SMTP tối đa 255 ký tự.' }),
  pass: z
    .string({ error: 'Mật khẩu SMTP phải là chuỗi ký tự.' })
    .max(256, { error: 'Mật khẩu SMTP tối đa 256 ký tự.' }),
  from: z
    .string({ error: 'Email người gửi phải là chuỗi ký tự.' })
    .trim()
    .refine((value) => value === '' || emailSchema.safeParse(value).success, {
      error: 'Email người gửi không hợp lệ.',
    }),
});
export type SmtpSettingsInput = z.input<typeof smtpSettingsSchema>;

export const SMTP_TEST_TO_MESSAGE = 'Email nhận không hợp lệ.';

/**
 * Body của `POST /settings/smtp/test` (FR-133): địa chỉ nhận email thử, được trim. Email gửi bằng
 * cấu hình SMTP đã lưu, không bằng giá trị đang sửa trên form.
 */
export const smtpTestSchema = z.object({
  to: z
    .string({ error: SMTP_TEST_TO_MESSAGE })
    .trim()
    .refine((value) => emailSchema.safeParse(value).success, { error: SMTP_TEST_TO_MESSAGE }),
});
export type SmtpTestInput = z.input<typeof smtpTestSchema>;

/** Schema body PUT theo nhóm. */
export const EDITABLE_SETTINGS_SCHEMAS = Object.freeze({
  company: companySettingsSchema,
  bank: bankSettingsSchema,
  license: licenseSettingsSchema,
  smtp: smtpSettingsSchema,
});

/** `GET /settings/company`. `logoKey` là khóa file logo trong FileStorage; null = chưa có logo. */
export interface CompanySettings extends z.output<typeof companySettingsSchema> {
  logoKey: string | null;
}

/** `GET /settings/bank`. `bankName` là tên viết tắt của ngân hàng theo `bin` (danh sách `GET /banks`). */
export interface BankSettings extends z.output<typeof bankSettingsSchema> {
  bankName: string;
}

/** `GET /settings/license`. */
export type LicenseSettings = z.output<typeof licenseSettingsSchema>;

/** `GET /settings/smtp`. `pass` là `SMTP_PASSWORD_MASK` khi đã có mật khẩu, `''` khi chưa có. */
export type SmtpSettings = z.output<typeof smtpSettingsSchema>;

/** Cấu hình đọc ra theo nhóm. */
export interface EditableSettings {
  company: CompanySettings;
  bank: BankSettings;
  license: LicenseSettings;
  smtp: SmtpSettings;
}

/** Body PUT theo nhóm. */
export interface EditableSettingsInput {
  company: CompanySettingsInput;
  bank: BankSettingsInput;
  license: LicenseSettingsInput;
  smtp: SmtpSettingsInput;
}

/** `GET /settings/public` (mọi người đã đăng nhập): thông tin công ty và `warnDays`, không thêm gì. */
export interface PublicSettings {
  company: Pick<CompanySettings, 'name' | 'address' | 'phone' | 'zalo' | 'logoKey'>;
  license: Pick<LicenseSettings, 'warnDays'>;
}

/**
 * `GET /settings/public-key` (ADMIN): khóa công khai Ed25519 đang ký license. `publicKey` là base64
 * chuẩn của 32 byte thô (44 ký tự), đúng chuỗi phần mềm nhúng vào `PUBLIC_KEYS` (architecture 8.2,
 * 8.3), không phải PEM.
 */
export interface LicensePublicKey {
  kid: string;
  publicKey: string;
}

/** Một ngân hàng của `GET /banks` (VietQR, mã BIN NAPAS). */
export interface Bank {
  bin: string;
  shortName: string;
  name: string;
}
