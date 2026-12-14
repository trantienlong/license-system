import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WARN_DAYS,
  EDITABLE_SETTINGS_SCHEMAS,
  EDITABLE_SETTING_GROUPS,
  LOGO_CONTENT_TYPES,
  LOGO_MAX_BYTES,
  SMTP_PASSWORD_MASK,
  SMTP_PASSWORD_REENTER_MESSAGE,
  VIETQR_PREVIEW_AMOUNT,
  VIETQR_PREVIEW_CONTENT,
  bankSettingsSchema,
  companySettingsSchema,
  licenseSettingsSchema,
  smtpPasswordReentryRequired,
  smtpSettingsSchema,
  smtpTestSchema,
  vietQrPreviewQuerySchema,
} from '../index';

const COMPANY = { name: 'Công ty ABC', address: '1 Lê Lợi', phone: '0901 234 567', zalo: '0901' };
const BANK = { bin: '970436', accountNo: '0123456789', accountName: 'CONG TY ABC' };
const LICENSE = {
  warnDays: 2,
  trialDays: 3,
  offlineGraceHours: 24,
  heartbeatIntervalMinutes: 5,
  sessionPolicy: 'KICK_OLD',
  defaultMaxDevices: 1,
  requireReceiptImage: false,
  transferCodePrefix: 'LIC',
};
const SMTP = {
  host: 'smtp.example.com',
  port: 587,
  user: 'mailer',
  pass: 'Smtp-Secret-1',
  from: 'noreply@example.com',
};

interface SafeParser {
  safeParse(input: unknown): {
    success: boolean;
    error?: { issues: { path: PropertyKey[]; message: string }[] };
  };
}

/** Các trường sai (đường dẫn nối bằng dấu chấm); rỗng khi hợp lệ. */
function invalidFields(schema: SafeParser, input: unknown): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : (result.error?.issues ?? []).map((i) => i.path.join('.'));
}

function messages(schema: SafeParser, input: unknown): string[] {
  return (schema.safeParse(input).error?.issues ?? []).map((issue) => issue.message);
}

describe('settings constants', () => {
  it('has the agreed values', () => {
    expect(SMTP_PASSWORD_MASK).toBe('••••');
    expect(LOGO_MAX_BYTES).toBe(1_048_576);
    expect(DEFAULT_WARN_DAYS).toBe(2);
    expect(LOGO_CONTENT_TYPES).toEqual(['image/png', 'image/jpeg']);
    expect(EDITABLE_SETTING_GROUPS).toEqual(['company', 'bank', 'license', 'smtp']);
    expect(Object.keys(EDITABLE_SETTINGS_SCHEMAS)).toEqual([...EDITABLE_SETTING_GROUPS]);
  });
});

describe('companySettingsSchema', () => {
  it('trims every field and strips unknown keys (logoKey included)', () => {
    expect(
      companySettingsSchema.parse({
        name: '  Công ty ABC ',
        address: ' 1 Lê Lợi ',
        phone: ' +84 (28) 123.456-7 ',
        zalo: ' 0901 ',
        logoKey: 'hack',
      }),
    ).toEqual({
      name: 'Công ty ABC',
      address: '1 Lê Lợi',
      phone: '+84 (28) 123.456-7',
      zalo: '0901',
    });
  });

  it('accepts empty optional fields and the boundary lengths', () => {
    expect(
      companySettingsSchema.safeParse({ name: 'A', address: '', phone: '', zalo: '' }).success,
    ).toBe(true);
    expect(
      companySettingsSchema.safeParse({
        name: 'n'.repeat(200),
        address: 'a'.repeat(500),
        phone: '1'.repeat(30),
        zalo: 'z'.repeat(100),
      }).success,
    ).toBe(true);
  });

  it.each([
    ['an empty name', { ...COMPANY, name: '' }, 'name'],
    ['a blank name', { ...COMPANY, name: '   ' }, 'name'],
    ['a name over 200 characters', { ...COMPANY, name: 'n'.repeat(201) }, 'name'],
    ['an address over 500 characters', { ...COMPANY, address: 'a'.repeat(501) }, 'address'],
    ['a phone over 30 characters', { ...COMPANY, phone: '1'.repeat(31) }, 'phone'],
    ['a phone with letters', { ...COMPANY, phone: '0901 abc' }, 'phone'],
    ['a zalo over 100 characters', { ...COMPANY, zalo: 'z'.repeat(101) }, 'zalo'],
    ['a missing zalo', { name: 'A', address: '', phone: '' }, 'zalo'],
    ['a numeric phone', { ...COMPANY, phone: 901234567 }, 'phone'],
  ])('rejects %s', (_name, input, field) => {
    expect(invalidFields(companySettingsSchema, input)).toEqual([field]);
  });

  it('reports Vietnamese messages', () => {
    expect(messages(companySettingsSchema, { ...COMPANY, name: ' ' })).toEqual([
      'Nhập tên công ty.',
    ]);
    expect(messages(companySettingsSchema, { ...COMPANY, name: 'n'.repeat(201) })).toEqual([
      'Tên công ty tối đa 200 ký tự.',
    ]);
  });
});

describe('bankSettingsSchema', () => {
  it('trims the account name and strips bankName', () => {
    expect(
      bankSettingsSchema.parse({ ...BANK, accountName: ' CONG TY ABC ', bankName: 'X' }),
    ).toEqual(BANK);
  });

  it('accepts the boundary lengths', () => {
    expect(
      bankSettingsSchema.safeParse({ bin: '970436', accountNo: 'A', accountName: 'B' }).success,
    ).toBe(true);
    expect(
      bankSettingsSchema.safeParse({
        bin: '970436',
        accountNo: 'Ab1'.repeat(6) + '9',
        accountName: 'n'.repeat(100),
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a 5-digit bin', { ...BANK, bin: '97043' }, 'bin'],
    ['a bin with letters', { ...BANK, bin: '97043a' }, 'bin'],
    ['an empty bin', { ...BANK, bin: '' }, 'bin'],
    ['a missing bin', { accountNo: '1', accountName: 'A' }, 'bin'],
    ['an empty account number', { ...BANK, accountNo: '' }, 'accountNo'],
    ['an account number over 19 characters', { ...BANK, accountNo: '1'.repeat(20) }, 'accountNo'],
    ['an account number with a dash', { ...BANK, accountNo: '0123-456' }, 'accountNo'],
    ['an account number with spaces', { ...BANK, accountNo: ' 0123 ' }, 'accountNo'],
    ['a blank account name', { ...BANK, accountName: '  ' }, 'accountName'],
    [
      'an account name over 100 characters',
      { ...BANK, accountName: 'n'.repeat(101) },
      'accountName',
    ],
  ])('rejects %s', (_name, input, field) => {
    expect(invalidFields(bankSettingsSchema, input)).toEqual([field]);
  });

  it('asks to choose a bank when the bin is missing', () => {
    expect(messages(bankSettingsSchema, { ...BANK, bin: undefined })).toEqual(['Chọn ngân hàng.']);
  });
});

describe('vietQrPreviewQuerySchema', () => {
  const QUERY = { bin: '970436', accountNo: '0123456789' };

  it('has the sample amount and content of the preview QR', () => {
    expect(VIETQR_PREVIEW_AMOUNT).toBe(10_000);
    expect(VIETQR_PREVIEW_CONTENT).toBe('QR MAU');
  });

  it('accepts a bank and an account number, stripping other keys', () => {
    expect(vietQrPreviewQuerySchema.parse({ ...QUERY, accountName: 'CONG TY ABC' })).toStrictEqual(
      QUERY,
    );
  });

  it.each([
    ['a missing account number', { bin: '970436' }, 'accountNo'],
    ['an empty account number', { ...QUERY, accountNo: '' }, 'accountNo'],
    ['an account number with spaces', { ...QUERY, accountNo: '0123 456' }, 'accountNo'],
    ['a 5-digit bin', { ...QUERY, bin: '97043' }, 'bin'],
    ['a missing bin', { accountNo: '0123456789' }, 'bin'],
  ])('rejects %s', (_name, input, field) => {
    expect(invalidFields(vietQrPreviewQuerySchema, input)).toEqual([field]);
  });

  it('uses the bank settings messages', () => {
    expect(messages(vietQrPreviewQuerySchema, { bin: '970436' })).toEqual(['Nhập số tài khoản.']);
    expect(messages(vietQrPreviewQuerySchema, { ...QUERY, bin: '97043' })).toEqual([
      'Chọn ngân hàng.',
    ]);
  });
});

describe('licenseSettingsSchema', () => {
  it('accepts the FR-132 defaults', () => {
    expect(licenseSettingsSchema.parse(LICENSE)).toEqual(LICENSE);
  });

  it('trims and uppercases the transfer code prefix', () => {
    expect(
      licenseSettingsSchema.parse({ ...LICENSE, transferCodePrefix: '  gh2 ' }).transferCodePrefix,
    ).toBe('GH2');
  });

  it.each([
    ['warnDays', 0, 30],
    ['trialDays', 1, 90],
    ['offlineGraceHours', 0, 720],
    ['heartbeatIntervalMinutes', 1, 10],
    ['defaultMaxDevices', 1, 100],
  ] as const)('accepts %s from %i to %i and nothing outside', (field, min, max) => {
    expect(licenseSettingsSchema.safeParse({ ...LICENSE, [field]: min }).success).toBe(true);
    expect(licenseSettingsSchema.safeParse({ ...LICENSE, [field]: max }).success).toBe(true);
    for (const value of [min - 1, max + 1, min + 0.5, Number.NaN, Infinity, String(min), null]) {
      expect(invalidFields(licenseSettingsSchema, { ...LICENSE, [field]: value })).toEqual([field]);
    }
  });

  it('uses one message for every number error', () => {
    for (const value of [-1, 31, 1.5, null, undefined]) {
      expect(messages(licenseSettingsSchema, { ...LICENSE, warnDays: value })).toEqual([
        'Số ngày cảnh báo trước hạn phải là số nguyên từ 0 đến 30.',
      ]);
    }
  });

  it.each([
    ['an unknown session policy', { ...LICENSE, sessionPolicy: 'X' }, 'sessionPolicy'],
    ['a string boolean', { ...LICENSE, requireReceiptImage: 'false' }, 'requireReceiptImage'],
    ['a one-character prefix', { ...LICENSE, transferCodePrefix: 'L' }, 'transferCodePrefix'],
    [
      'an 11-character prefix',
      { ...LICENSE, transferCodePrefix: 'A'.repeat(11) },
      'transferCodePrefix',
    ],
    ['a prefix with a dash', { ...LICENSE, transferCodePrefix: 'LI-C' }, 'transferCodePrefix'],
    ['a prefix with an accent', { ...LICENSE, transferCodePrefix: 'LÍC' }, 'transferCodePrefix'],
  ])('rejects %s', (_name, input, field) => {
    expect(invalidFields(licenseSettingsSchema, input)).toEqual([field]);
  });

  it('accepts both session policies and the prefix boundaries', () => {
    for (const sessionPolicy of ['KICK_OLD', 'REJECT_NEW']) {
      expect(licenseSettingsSchema.safeParse({ ...LICENSE, sessionPolicy }).success).toBe(true);
    }
    for (const transferCodePrefix of ['AB', 'A1B2C3D4E5']) {
      expect(licenseSettingsSchema.safeParse({ ...LICENSE, transferCodePrefix }).success).toBe(
        true,
      );
    }
  });

  it('reports every missing field', () => {
    expect(invalidFields(licenseSettingsSchema, {}).sort()).toEqual(Object.keys(LICENSE).sort());
  });
});

describe('smtpSettingsSchema', () => {
  it('trims host and from, keeps user and pass as is', () => {
    expect(
      smtpSettingsSchema.parse({
        ...SMTP,
        host: ' smtp.example.com ',
        user: ' mailer ',
        pass: ' secret ',
        from: ' noreply@example.com ',
      }),
    ).toEqual({ ...SMTP, user: ' mailer ', pass: ' secret ' });
  });

  it('accepts an empty configuration, the mask and the boundaries', () => {
    expect(
      smtpSettingsSchema.safeParse({ host: '', port: 587, user: '', pass: '', from: '' }).success,
    ).toBe(true);
    expect(smtpSettingsSchema.safeParse({ ...SMTP, pass: SMTP_PASSWORD_MASK }).success).toBe(true);
    expect(
      smtpSettingsSchema.safeParse({
        host: 'h'.repeat(255),
        port: 65535,
        user: 'u'.repeat(255),
        pass: 'p'.repeat(256),
        from: '',
      }).success,
    ).toBe(true);
    expect(smtpSettingsSchema.safeParse({ ...SMTP, port: 1 }).success).toBe(true);
  });

  it.each([
    ['port 0', { ...SMTP, port: 0 }, 'port'],
    ['port 65536', { ...SMTP, port: 65536 }, 'port'],
    ['a string port', { ...SMTP, port: '587' }, 'port'],
    ['a host with a space', { ...SMTP, host: 'smtp example.com' }, 'host'],
    ['a host over 255 characters', { ...SMTP, host: 'h'.repeat(256) }, 'host'],
    ['a user over 255 characters', { ...SMTP, user: 'u'.repeat(256) }, 'user'],
    ['a password over 256 characters', { ...SMTP, pass: 'p'.repeat(257) }, 'pass'],
    ['an invalid sender email', { ...SMTP, from: 'not-an-email' }, 'from'],
    ['a missing password', { host: '', port: 587, user: '', from: '' }, 'pass'],
  ])('rejects %s', (_name, input, field) => {
    expect(invalidFields(smtpSettingsSchema, input)).toEqual([field]);
  });

  it('reports Vietnamese messages', () => {
    expect(messages(smtpSettingsSchema, { ...SMTP, port: 0 })).toEqual([
      'Cổng SMTP phải là số nguyên từ 1 đến 65535.',
    ]);
    expect(messages(smtpSettingsSchema, { ...SMTP, from: 'x' })).toEqual([
      'Email người gửi không hợp lệ.',
    ]);
  });
});

describe('smtpTestSchema', () => {
  it('trims the recipient and strips unknown keys', () => {
    expect(smtpTestSchema.parse({ to: ' nhan@example.com ', host: 'x' })).toEqual({
      to: 'nhan@example.com',
    });
  });

  it.each([
    ['an address without @', { to: 'abc' }],
    ['an empty address', { to: '' }],
    ['a blank address', { to: '   ' }],
    ['two addresses', { to: 'a@example.com, b@example.com' }],
    ['an address with a line break', { to: 'a@example.com\r\nBcc: b@example.com' }],
    ['a missing address', {}],
    ['a numeric address', { to: 1 }],
  ])('rejects %s on the to field with one Vietnamese message', (_name, input) => {
    expect(invalidFields(smtpTestSchema, input)).toEqual(['to']);
    expect(messages(smtpTestSchema, input)).toEqual(['Email nhận không hợp lệ.']);
  });
});

describe('smtpPasswordReentryRequired (Story 7.2)', () => {
  const saved = { host: 'smtp.example.com', user: 'mailer', pass: 'v1:cipher' };

  it('requires a new password when the host or the user changes with the mask', () => {
    expect(
      smtpPasswordReentryRequired(
        { host: 'smtp.other.example', user: 'mailer', pass: SMTP_PASSWORD_MASK },
        saved,
      ),
    ).toBe(true);
    expect(
      smtpPasswordReentryRequired(
        { host: 'smtp.example.com', user: 'other', pass: SMTP_PASSWORD_MASK },
        saved,
      ),
    ).toBe(true);
    expect(SMTP_PASSWORD_REENTER_MESSAGE).toBe(
      'Nhập lại mật khẩu SMTP khi đổi máy chủ hoặc tài khoản.',
    );
  });

  it('does not require it for the same host and user, a new password, or no stored password', () => {
    expect(
      smtpPasswordReentryRequired(
        { host: ' smtp.example.com ', user: 'mailer', pass: SMTP_PASSWORD_MASK },
        saved,
      ),
    ).toBe(false);
    expect(
      smtpPasswordReentryRequired({ host: 'smtp.other.example', user: 'x', pass: 'moi' }, saved),
    ).toBe(false);
    expect(
      smtpPasswordReentryRequired({ host: 'smtp.other.example', user: 'x', pass: '' }, saved),
    ).toBe(false);
    expect(
      smtpPasswordReentryRequired(
        { host: 'smtp.other.example', user: 'x', pass: SMTP_PASSWORD_MASK },
        { ...saved, pass: '' },
      ),
    ).toBe(false);
  });
});
