import { randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  AuditAction,
  AuditEntityType,
  ErrorCode,
  SMTP_PASSWORD_MASK,
} from '@license-system/shared';
import type { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import type { Env } from '../../config/env';
import type { PrismaService } from '../../prisma/prisma.service';
import type { FileStorage } from '../files/file-storage';
import { SETTING_DEFAULTS } from './defaults';
import { decryptSecret, encryptSecret } from './secret-box';
import { SettingsService } from './settings.service';

const ACTOR_ID = '6f1c0000-0000-4000-8000-000000000001';
const KEY = randomBytes(32);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5]);
const OLD_LOGO = 'logos/11111111-1111-4111-8111-111111111111.png';
const LOGO_KEY_PATTERN =
  /^logos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(png|jpg)$/;

interface SetupOptions {
  /** Giá trị đã lưu theo nhóm (dòng `Setting`). */
  stored?: Record<string, unknown>;
  /** Ghi `Setting` trong transaction ném lỗi này. */
  updateError?: Error;
  /** `storage.delete` ném lỗi này. */
  deleteError?: Error;
}

/** Service với Prisma, nhật ký và FileStorage giả. `steps` ghi thứ tự các bước. */
function setup({ stored = {}, updateError, deleteError }: SetupOptions = {}) {
  const steps: string[] = [];
  const files = new Map<string, Buffer>();
  const tx = {
    $executeRaw: jest.fn(() => {
      steps.push('insert');
      return Promise.resolve(0);
    }),
    $queryRaw: jest.fn((_strings: TemplateStringsArray, group: string) => {
      steps.push('lock');
      return Promise.resolve([{ value: stored[group] ?? {} }]);
    }),
    setting: {
      update: jest.fn(() => {
        steps.push('update');
        return updateError ? Promise.reject(updateError) : Promise.resolve({});
      }),
    },
  };
  const prisma = {
    setting: {
      findUnique: jest.fn(({ where }: { where: { key: string } }) =>
        Promise.resolve(where.key in stored ? { value: stored[where.key] } : null),
      ),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => {
      steps.push('begin');
      return fn(tx).then((result) => {
        steps.push('commit');
        return result;
      });
    }),
  };
  const audit = {
    log: jest.fn(() => {
      steps.push('audit');
      return Promise.resolve();
    }),
  };
  const storage: jest.Mocked<FileStorage> = {
    put: jest.fn((key: string, data: Buffer) => {
      steps.push(`put ${key}`);
      files.set(key, data);
      return Promise.resolve();
    }),
    get: jest.fn((key: string) => Promise.resolve(files.get(key) ?? null)),
    delete: jest.fn((key: string) => {
      steps.push(`delete ${key}`);
      if (deleteError) {
        return Promise.reject(deleteError);
      }
      files.delete(key);
      return Promise.resolve();
    }),
  };
  const env = { SETTINGS_ENC_KEY: KEY.toString('base64') } as Env;
  const service = new SettingsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    storage,
    env,
  );
  return { service, prisma, tx, audit, storage, files, steps };
}

/** Giá trị được ghi vào `Setting` ở lần `update` thứ `index`. */
function writtenValue(tx: ReturnType<typeof setup>['tx'], index = 0): Record<string, unknown> {
  const calls = tx.setting.update.mock.calls as unknown as [
    { data: { value: Record<string, unknown> } },
  ][];
  return calls[index]![0].data.value;
}

const SMTP_INPUT = {
  host: 'smtp.example.com',
  port: 587,
  user: 'mailer',
  pass: 'Smtp-Secret-1',
  from: 'noreply@example.com',
};

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('SettingsService reads', () => {
  it('masks a stored SMTP password and never returns the ciphertext', async () => {
    const cipher = encryptSecret('Smtp-Secret-1', KEY);
    const { service } = setup({ stored: { smtp: { ...SMTP_INPUT, pass: cipher } } });

    const smtp = await service.view('smtp');

    expect(smtp).toEqual({ ...SMTP_INPUT, pass: SMTP_PASSWORD_MASK });
    expect(JSON.stringify(smtp)).not.toContain(cipher);
  });

  it('returns an empty SMTP password when none is stored', async () => {
    const { service } = setup();
    await expect(service.view('smtp')).resolves.toEqual(SETTING_DEFAULTS.smtp);
  });

  it('decrypts the SMTP password only for getSmtpWithPassword', async () => {
    const { service } = setup({
      stored: { smtp: { ...SMTP_INPUT, pass: encryptSecret('Smtp-Secret-1', KEY) } },
    });
    await expect(service.getSmtpWithPassword()).resolves.toEqual(SMTP_INPUT);

    const empty = setup();
    await expect(empty.service.getSmtpWithPassword()).resolves.toMatchObject({ pass: '' });
  });

  it('views only the known keys of a group', async () => {
    const { service } = setup({ stored: { company: { name: 'ABC', extra: 'x' } } });
    await expect(service.view('company')).resolves.toEqual({
      ...SETTING_DEFAULTS.company,
      name: 'ABC',
    });
  });

  it('builds the public settings from company and license only', async () => {
    const { service } = setup({
      stored: {
        company: { name: 'ABC', phone: '0901', logoKey: OLD_LOGO, extra: 'x' },
        license: { warnDays: 5, trialDays: 9 },
      },
    });
    await expect(service.getPublic()).resolves.toEqual({
      company: { name: 'ABC', address: '', phone: '0901', zalo: '', logoKey: OLD_LOGO },
      license: { warnDays: 5 },
    });
  });
});

describe('SettingsService.update (through the public writers)', () => {
  it('inserts the row, locks it, writes, then audits inside one transaction', async () => {
    const { service, tx, audit, steps } = setup({ stored: { license: { warnDays: 4 } } });

    const result = await service.updateLicense(
      { ...SETTING_DEFAULTS.license, warnDays: 5 },
      ACTOR_ID,
    );

    expect(result).toEqual({ ...SETTING_DEFAULTS.license, warnDays: 5 });
    expect(steps).toEqual(['begin', 'insert', 'lock', 'update', 'audit', 'commit']);
    expect(tx.setting.update).toHaveBeenCalledWith({
      where: { key: 'license' },
      data: { value: { ...SETTING_DEFAULTS.license, warnDays: 5 }, updatedById: ACTOR_ID },
    });
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.SETTINGS_UPDATE,
        entityType: AuditEntityType.SETTING,
        entityId: 'license',
        before: { ...SETTING_DEFAULTS.license, warnDays: 4 },
        after: { ...SETTING_DEFAULTS.license, warnDays: 5 },
      },
      tx,
    );
  });

  it('keeps the logo key when the company is updated', async () => {
    const { service, tx } = setup({ stored: { company: { name: 'Cũ', logoKey: OLD_LOGO } } });

    const result = await service.updateCompany(
      { name: 'Mới', address: '', phone: '', zalo: '' },
      ACTOR_ID,
    );

    expect(result.logoKey).toBe(OLD_LOGO);
    expect(writtenValue(tx)).toEqual({
      name: 'Mới',
      address: '',
      phone: '',
      zalo: '',
      logoKey: OLD_LOGO,
    });
  });

  it('takes the bank name from the bank list', async () => {
    const { service } = setup();
    await expect(
      service.updateBank({ bin: '970436', accountNo: '0123', accountName: 'ABC' }, ACTOR_ID),
    ).resolves.toEqual({
      bin: '970436',
      bankName: 'Vietcombank',
      accountNo: '0123',
      accountName: 'ABC',
    });
  });

  it('rejects an unknown BIN on the bin field without writing', async () => {
    const { service, prisma } = setup();

    const err = await service
      .updateBank({ bin: '999999', accountNo: '0123', accountName: 'ABC' }, ACTOR_ID)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(400);
    expect((err as AppException).code).toBe(ErrorCode.VALIDATION_ERROR);
    expect((err as AppException).details).toEqual({
      fields: [{ field: 'bin', message: 'Ngân hàng không có trong danh sách.' }],
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('SettingsService.updateSmtp', () => {
  it('encrypts a new password and returns the mask', async () => {
    const { service, tx } = setup();

    const result = await service.updateSmtp(SMTP_INPUT, ACTOR_ID);

    expect(result).toEqual({ ...SMTP_INPUT, pass: SMTP_PASSWORD_MASK });
    const stored = writtenValue(tx).pass as string;
    expect(stored).not.toContain('Smtp-Secret-1');
    expect(decryptSecret(stored, KEY)).toBe('Smtp-Secret-1');
  });

  it('keeps the stored ciphertext when the mask is sent', async () => {
    const cipher = encryptSecret('Smtp-Secret-1', KEY);
    const { service, tx } = setup({ stored: { smtp: { ...SMTP_INPUT, pass: cipher } } });

    const result = await service.updateSmtp({ ...SMTP_INPUT, pass: SMTP_PASSWORD_MASK }, ACTOR_ID);

    expect(result.pass).toBe(SMTP_PASSWORD_MASK);
    expect(writtenValue(tx).pass).toBe(cipher);
  });

  it('keeps an empty password when the mask is sent and nothing is stored', async () => {
    const { service, tx } = setup();
    const result = await service.updateSmtp({ ...SMTP_INPUT, pass: SMTP_PASSWORD_MASK }, ACTOR_ID);
    expect(result.pass).toBe('');
    expect(writtenValue(tx).pass).toBe('');
  });

  it('clears the password when an empty string is sent', async () => {
    const cipher = encryptSecret('Smtp-Secret-1', KEY);
    const { service, tx } = setup({ stored: { smtp: { ...SMTP_INPUT, pass: cipher } } });

    const result = await service.updateSmtp({ ...SMTP_INPUT, pass: '' }, ACTOR_ID);

    expect(result.pass).toBe('');
    expect(writtenValue(tx).pass).toBe('');
  });
});

describe('SettingsService.setCompanyLogo', () => {
  it('stores a PNG under a new UUID key, then deletes the old logo after the commit', async () => {
    const { service, files, steps } = setup({ stored: { company: { logoKey: OLD_LOGO } } });
    files.set(OLD_LOGO, Buffer.from('old'));

    const result = await service.setCompanyLogo(PNG, ACTOR_ID);

    expect(result.logoKey).toMatch(LOGO_KEY_PATTERN);
    expect(result.logoKey).toMatch(/\.png$/);
    expect(files.get(result.logoKey!)).toEqual(PNG);
    expect(files.has(OLD_LOGO)).toBe(false);
    expect(steps).toEqual([
      `put ${result.logoKey}`,
      'begin',
      'insert',
      'lock',
      'update',
      'audit',
      'commit',
      `delete ${OLD_LOGO}`,
    ]);
  });

  it('uses .jpg for a JPEG and deletes nothing when there was no logo', async () => {
    const { service, storage } = setup();

    const result = await service.setCompanyLogo(JPEG, ACTOR_ID);

    expect(result.logoKey).toMatch(LOGO_KEY_PATTERN);
    expect(result.logoKey).toMatch(/\.jpg$/);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('audits the whole company group with the new logo key', async () => {
    const { service, audit } = setup({ stored: { company: { name: 'ABC', logoKey: OLD_LOGO } } });

    const result = await service.setCompanyLogo(PNG, ACTOR_ID);

    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'company',
        before: { ...SETTING_DEFAULTS.company, name: 'ABC', logoKey: OLD_LOGO },
        after: { ...SETTING_DEFAULTS.company, name: 'ABC', logoKey: result.logoKey },
      }),
      expect.anything(),
    );
  });

  it.each([
    ['text', Buffer.from('not an image')],
    ['GIF', Buffer.from('GIF89a', 'latin1')],
    ['WebP (receipt images only)', Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1')],
    ['empty', Buffer.alloc(0)],
  ])('rejects %s on the file field before storing anything', async (_name, data) => {
    const { service, storage, prisma } = setup();

    const err = await service.setCompanyLogo(data, ACTOR_ID).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(400);
    expect((err as AppException).details).toEqual({
      fields: [{ field: 'file', message: 'Logo phải là ảnh PNG hoặc JPEG.' }],
    });
    expect(storage.put).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('deletes the new file and rethrows when the transaction fails', async () => {
    const failure = new Error('db down');
    const { service, files, storage } = setup({
      stored: { company: { logoKey: OLD_LOGO } },
      updateError: failure,
    });
    files.set(OLD_LOGO, Buffer.from('old'));

    await expect(service.setCompanyLogo(PNG, ACTOR_ID)).rejects.toBe(failure);

    const newKey = storage.put.mock.calls[0]![0];
    expect(storage.delete).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith(newKey);
    expect(files.has(newKey)).toBe(false);
    expect(files.has(OLD_LOGO)).toBe(true);
  });

  it('still rethrows the transaction error when removing the new file fails too', async () => {
    const failure = new Error('db down');
    const { service } = setup({ updateError: failure, deleteError: new Error('disk') });

    await expect(service.setCompanyLogo(PNG, ACTOR_ID)).rejects.toBe(failure);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('only logs a warning when the old logo cannot be deleted', async () => {
    const { service } = setup({
      stored: { company: { logoKey: OLD_LOGO } },
      deleteError: new Error('EACCES'),
    });

    const result = await service.setCompanyLogo(PNG, ACTOR_ID);

    expect(result.logoKey).toMatch(LOGO_KEY_PATTERN);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(OLD_LOGO);
    expect(String(warn.mock.calls[0][0])).toContain('EACCES');
  });
});

describe('SettingsService.readCompanyLogo', () => {
  it.each([
    ['image/png', 'logos/a.png'],
    ['image/jpeg', 'logos/a.jpg'],
  ])('returns the bytes with %s from the key extension', async (contentType, key) => {
    const { service, files } = setup({ stored: { company: { logoKey: key } } });
    files.set(key, PNG);

    await expect(service.readCompanyLogo()).resolves.toEqual({ data: PNG, contentType });
  });

  it.each([
    ['there is no logo', undefined, false],
    ['the file is gone', 'logos/a.png', false],
    ['the key has an unknown extension', 'logos/a.gif', true],
  ])('is 404 when %s', async (_name, logoKey, hasFile) => {
    const { service, files } = setup({ stored: logoKey ? { company: { logoKey } } : {} });
    if (logoKey && hasFile) {
      files.set(logoKey, PNG);
    }

    const err = await service.readCompanyLogo().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(404);
    expect((err as AppException).code).toBe(ErrorCode.NOT_FOUND);
  });
});
