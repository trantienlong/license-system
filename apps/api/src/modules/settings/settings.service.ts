import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  APP_VERSION_LATEST_REQUIRED_MESSAGE,
  APP_VERSION_NOT_LISTED_MESSAGE,
  APP_VERSION_ORDER_MESSAGE,
  type AppSettings,
  AuditAction,
  AuditEntityType,
  type BankSettings,
  type BankSettingsInput,
  type CompanySettings,
  type CompanySettingsInput,
  type EditableSettingGroup,
  type EditableSettings,
  ErrorCode,
  LOGO_TYPE_MESSAGE,
  type LicenseSettings,
  type LicenseSettingsInput,
  type LogoContentType,
  type PublicSettings,
  SMTP_PASSWORD_MASK,
  SMTP_PASSWORD_REENTER_MESSAGE,
  type SmtpSettings,
  type SmtpSettingsInput,
  UNKNOWN_BANK_MESSAGE,
  type ValidationFieldError,
  smtpPasswordReentryRequired,
} from '@license-system/shared';
import { gt } from 'semver';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage';
import { detectImageType } from '../files/image-type';
import { findBank } from '../vietqr/banks';
import { SETTING_DEFAULTS, type SettingGroup, type SettingValues } from './defaults';
import { decryptSecret, encryptSecret } from './secret-box';

/** Thư mục (tiền tố khóa) của logo công ty trong FileStorage. */
export const LOGO_KEY_PREFIX = 'logos/';

const LOGO_EXTENSIONS: Readonly<Record<LogoContentType, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

const LOGO_CONTENT_TYPE_BY_EXTENSION: ReadonlyMap<string, LogoContentType> = new Map(
  Object.entries(LOGO_EXTENSIONS).map(([type, ext]) => [`.${ext}`, type as LogoContentType]),
);

/** Logo công ty đọc từ FileStorage. */
export interface CompanyLogo {
  data: Buffer;
  contentType: LogoContentType;
}

/** Trước / sau của một lần ghi nhóm, ở dạng lưu. */
interface SettingChange<G extends SettingGroup> {
  before: SettingValues[G];
  after: SettingValues[G];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Giá trị đã lưu gộp nông lên mặc định (các nhóm đều phẳng). Luôn trả object mới. */
function merge<G extends SettingGroup>(group: G, stored: unknown): SettingValues[G] {
  return {
    ...SETTING_DEFAULTS[group],
    ...(isPlainObject(stored) ? stored : {}),
  } as SettingValues[G];
}

/**
 * Dạng API trả về của từng nhóm, chỉ gồm các khóa đã biết. `smtp.pass` thành `SMTP_PASSWORD_MASK`
 * khi đã có mật khẩu, `''` khi chưa có: không giải mã, không bao giờ trả bản mã hóa.
 */
const VIEWS: { [G in EditableSettingGroup]: (stored: SettingValues[G]) => EditableSettings[G] } = {
  company: ({ name, address, phone, zalo, logoKey }) => ({ name, address, phone, zalo, logoKey }),
  bank: ({ bin, bankName, accountNo, accountName }) => ({ bin, bankName, accountNo, accountName }),
  license: (license) => ({
    warnDays: license.warnDays,
    trialDays: license.trialDays,
    offlineGraceHours: license.offlineGraceHours,
    heartbeatIntervalMinutes: license.heartbeatIntervalMinutes,
    sessionPolicy: license.sessionPolicy,
    defaultMaxDevices: license.defaultMaxDevices,
    requireReceiptImage: license.requireReceiptImage,
    transferCodePrefix: license.transferCodePrefix,
  }),
  smtp: ({ host, port, user, pass, from }) => ({
    host,
    port,
    user,
    pass: pass === '' ? '' : SMTP_PASSWORD_MASK,
    from,
  }),
};

/** Dạng API trả về của nhóm `app` (Story 3.4), chỉ gồm hai khóa đã biết. */
function viewAppSettings({ latestVersion, minSupportedVersion }: AppSettings): AppSettings {
  return { latestVersion, minSupportedVersion };
}

function validationErrors(fields: ValidationFieldError[]): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, { fields });
}

function validationError(field: string, message: string): AppException {
  return validationErrors([{ field, message }]);
}

/** Client đọc được bảng `Setting`: `PrismaService` hoặc transaction đang mở. */
type SettingReader = Pick<Prisma.TransactionClient, 'setting'>;

/**
 * Đọc / ghi cấu hình hệ thống (bảng `Setting`, mỗi nhóm một dòng, khóa là tên nhóm). Mọi lần ghi
 * đi qua `update`: một transaction khóa dòng, ghi `updatedById` và một dòng nhật ký
 * `SETTINGS_UPDATE` với cả nhóm trước / sau ở dạng lưu (`AuditService` che `pass`).
 */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private readonly encKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(ENV) env: Env,
  ) {
    this.encKey = Buffer.from(env.SETTINGS_ENC_KEY, 'base64');
  }

  /**
   * Cấu hình của một nhóm ở dạng lưu: giá trị đã lưu gộp nông lên mặc định, nên khóa chưa lưu lấy
   * mặc định. Chưa có dòng thì trả bản sao của mặc định. Luôn trả object mới. `smtp.pass` là bản
   * mã hóa (`getSmtpWithPassword` giải mã). `client` là transaction khi cần đọc trong transaction
   * đang mở (ví dụ xóa phiên bản app, Story 3.4); mặc định `PrismaService`.
   */
  async get<G extends SettingGroup>(
    group: G,
    client: SettingReader = this.prisma,
  ): Promise<SettingValues[G]> {
    const row = await client.setting.findUnique({
      where: { key: group },
      select: { value: true },
    });
    return merge(group, row?.value);
  }

  /** Cấu hình của một nhóm ở dạng API trả về (`smtp.pass` đã che). */
  async view<G extends EditableSettingGroup>(group: G): Promise<EditableSettings[G]> {
    return VIEWS[group](await this.get(group));
  }

  /** `GET /settings/app` (Story 3.4): bản mới nhất, bản tối thiểu (null = chưa chọn). */
  async viewApp(): Promise<AppSettings> {
    return viewAppSettings(await this.get('app'));
  }

  /** `GET /settings/public`: thông tin công ty và `warnDays`, không thêm khóa nào. */
  async getPublic(): Promise<PublicSettings> {
    const [company, license] = await Promise.all([this.get('company'), this.get('license')]);
    return {
      company: {
        name: company.name,
        address: company.address,
        phone: company.phone,
        zalo: company.zalo,
        logoKey: company.logoKey,
      },
      license: { warnDays: license.warnDays },
    };
  }

  /**
   * Cấu hình SMTP kèm mật khẩu đã giải mã, để gửi mail (Story 1.7). Không trả ra API. Mật khẩu
   * không giải mã được (ví dụ đã đổi `SETTINGS_ENC_KEY`) thì ném lỗi.
   */
  async getSmtpWithPassword(): Promise<SmtpSettings> {
    const smtp = await this.get('smtp');
    return { ...smtp, pass: smtp.pass === '' ? '' : decryptSecret(smtp.pass, this.encKey) };
  }

  /** Ghi thông tin công ty. `logoKey` giữ nguyên: chỉ đổi qua `setCompanyLogo`. */
  async updateCompany(input: CompanySettingsInput, actorId: string): Promise<CompanySettings> {
    const { after } = await this.update('company', actorId, (current) => ({
      name: input.name,
      address: input.address,
      phone: input.phone,
      zalo: input.zalo,
      logoKey: current.logoKey,
    }));
    return VIEWS.company(after);
  }

  /** Ghi ngân hàng nhận tiền. `bankName` lấy từ danh sách theo `bin`; BIN lạ thì 400 ở `bin`. */
  async updateBank(input: BankSettingsInput, actorId: string): Promise<BankSettings> {
    const bank = findBank(input.bin);
    if (!bank) {
      throw validationError('bin', UNKNOWN_BANK_MESSAGE);
    }
    const { after } = await this.update('bank', actorId, () => ({
      bin: bank.bin,
      bankName: bank.shortName,
      accountNo: input.accountNo,
      accountName: input.accountName,
    }));
    return VIEWS.bank(after);
  }

  async updateLicense(input: LicenseSettingsInput, actorId: string): Promise<LicenseSettings> {
    const { after } = await this.update('license', actorId, () => VIEWS.license(input));
    return VIEWS.license(after);
  }

  /**
   * Ghi SMTP. `pass`: `SMTP_PASSWORD_MASK` giữ bản đã lưu (đọc trong transaction đang khóa dòng,
   * nên là mật khẩu mới nhất), `''` xóa, chuỗi khác được mã hóa với IV mới.
   * Đã có mật khẩu lưu mà đổi `host` hoặc `user` vẫn gửi `SMTP_PASSWORD_MASK` (Story 7.2): 400
   * `VALIDATION_ERROR` ở `pass` (`SMTP_PASSWORD_REENTER_MESSAGE`), rollback, cấu hình và nhật ký
   * không đổi. Phiên ADMIN bị chiếm không trỏ được SMTP sang máy chủ khác để nhận mật khẩu đã lưu.
   */
  async updateSmtp(input: SmtpSettingsInput, actorId: string): Promise<SmtpSettings> {
    const { after } = await this.update('smtp', actorId, (current) => {
      if (smtpPasswordReentryRequired(input, current)) {
        throw validationError('pass', SMTP_PASSWORD_REENTER_MESSAGE);
      }
      return {
        host: input.host,
        port: input.port,
        user: input.user,
        pass: this.nextSmtpPass(input.pass, current.pass),
        from: input.from,
      };
    });
    return VIEWS.smtp(after);
  }

  /**
   * `PUT /settings/app` (Story 3.4): thay cả nhóm `app`. Trong transaction của `update` (đã khóa dòng
   * `Setting` `app` FOR UPDATE), khóa các dòng `AppVersion` được chọn `FOR SHARE` (thứ tự khóa:
   * `Setting` rồi `AppVersion`), để `DELETE /app-versions/:id` (khóa dòng `AppVersion` FOR UPDATE,
   * không khóa `Setting`) xếp hàng với lần ghi này: xóa trước thì dòng không còn và lần ghi bị 400,
   * ghi trước thì lần xóa đọc được cấu hình mới và bị 409 `APP_VERSION_IN_USE`.
   * Lỗi 400 `VALIDATION_ERROR` (rollback, cấu hình không đổi, không nhật ký):
   * - phiên bản không có trong danh sách: mỗi trường sai một mục trong `fields`;
   * - có bản tối thiểu mà chưa chọn bản mới nhất: `latestVersion` (UX 4.6 cần link tải);
   * - bản tối thiểu mới hơn bản mới nhất (semver): `minSupportedVersion`.
   */
  async updateApp(input: AppSettings, actorId: string): Promise<AppSettings> {
    const { latestVersion, minSupportedVersion } = input;
    const { after } = await this.update('app', actorId, async (_current, tx) => {
      const wanted = [latestVersion, minSupportedVersion].filter(
        (version): version is string => version !== null,
      );
      const found =
        wanted.length === 0
          ? []
          : await tx.$queryRaw<{ version: string }[]>`
              SELECT "version" FROM "AppVersion" WHERE "version" = ANY(${wanted}::text[])
              FOR SHARE`;
      const listed = new Set(found.map((row) => row.version));
      const unlisted: ValidationFieldError[] = (
        [
          ['latestVersion', latestVersion],
          ['minSupportedVersion', minSupportedVersion],
        ] as const
      )
        .filter(([, version]) => version !== null && !listed.has(version))
        .map(([field]) => ({ field, message: APP_VERSION_NOT_LISTED_MESSAGE }));
      if (unlisted.length > 0) {
        throw validationErrors(unlisted);
      }
      if (minSupportedVersion !== null && latestVersion === null) {
        throw validationError('latestVersion', APP_VERSION_LATEST_REQUIRED_MESSAGE);
      }
      if (
        minSupportedVersion !== null &&
        latestVersion !== null &&
        gt(minSupportedVersion, latestVersion)
      ) {
        throw validationError('minSupportedVersion', APP_VERSION_ORDER_MESSAGE);
      }
      return { latestVersion, minSupportedVersion };
    });
    return viewAppSettings(after);
  }

  /**
   * Đổi logo công ty: kiểm tra magic bytes (chỉ PNG / JPEG; WebP bị từ chối), lưu file mới với tên
   * UUID, ghi `logoKey`. Ghi DB lỗi thì xóa file vừa lưu rồi ném tiếp. Sau khi commit mới xóa logo
   * cũ; xóa lỗi chỉ ghi log, vì cấu hình đã đổi xong.
   */
  async setCompanyLogo(data: Buffer, actorId: string): Promise<CompanySettings> {
    const type = detectImageType(data);
    if (!isLogoContentType(type)) {
      throw validationError('file', LOGO_TYPE_MESSAGE);
    }
    const key = `${LOGO_KEY_PREFIX}${randomUUID()}.${LOGO_EXTENSIONS[type]}`;
    await this.storage.put(key, data);

    let change: SettingChange<'company'>;
    try {
      change = await this.update('company', actorId, (current) => ({ ...current, logoKey: key }));
    } catch (err) {
      await this.deleteQuietly(key);
      throw err;
    }

    const previous = change.before.logoKey;
    if (previous && previous !== key) {
      await this.deleteQuietly(previous);
    }
    return VIEWS.company(change.after);
  }

  /** Logo công ty đang dùng. Chưa có logo, file đã mất hoặc khóa lạ thì 404. */
  async readCompanyLogo(): Promise<CompanyLogo> {
    const { logoKey } = await this.get('company');
    const contentType = logoKey ? contentTypeOfKey(logoKey) : undefined;
    const data = logoKey && contentType ? await this.storage.get(logoKey) : null;
    if (!data || !contentType) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    }
    return { data, contentType };
  }

  private nextSmtpPass(input: string, stored: string): string {
    if (input === SMTP_PASSWORD_MASK) {
      return stored;
    }
    return input === '' ? '' : encryptSecret(input, this.encKey);
  }

  /** Xóa file, lỗi chỉ ghi log cảnh báo (không có khóa hay nội dung bí mật trong log). */
  private async deleteQuietly(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch (err) {
      this.logger.warn(
        `Không xóa được file ${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Ghi một nhóm. Tạo dòng rỗng nếu chưa có (giá trị `{}`, mặc định do `merge` thêm khi đọc), khóa
   * dòng (`FOR UPDATE`) để hai lần ghi đồng thời không đè nhau (PUT company không làm mất
   * `logoKey` vừa tải lên, `'••••'` giữ đúng mật khẩu mới nhất), rồi ghi giá trị mới, người sửa
   * và nhật ký trong cùng transaction. `next` nhận giá trị hiện tại và transaction (để đọc / khóa
   * thêm dòng khác, ví dụ nhóm `app`), có thể async; ném lỗi thì rollback, không ghi, không nhật ký.
   */
  private update<G extends SettingGroup>(
    group: G,
    actorId: string,
    next: (
      current: SettingValues[G],
      tx: Prisma.TransactionClient,
    ) => SettingValues[G] | Promise<SettingValues[G]>,
  ): Promise<SettingChange<G>> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "Setting" ("key", "value", "updatedAt")
        VALUES (${group}, '{}'::jsonb, now())
        ON CONFLICT ("key") DO NOTHING`;
      const rows = await tx.$queryRaw<{ value: unknown }[]>`
        SELECT "value" FROM "Setting" WHERE "key" = ${group} FOR UPDATE`;
      const before = merge(group, rows[0]?.value);
      const after = await next(before, tx);
      await tx.setting.update({
        where: { key: group },
        data: { value: after as unknown as Prisma.InputJsonObject, updatedById: actorId },
      });
      await this.audit.log(
        {
          action: AuditAction.SETTINGS_UPDATE,
          entityType: AuditEntityType.SETTING,
          entityId: group,
          before,
          after,
        },
        tx,
      );
      return { before, after };
    });
  }
}

/** Logo chỉ nhận PNG, JPEG (`detectImageType` còn nhận WebP cho ảnh biên lai). */
function isLogoContentType(type: string | null): type is LogoContentType {
  return type !== null && Object.hasOwn(LOGO_EXTENSIONS, type);
}

/** Loại ảnh theo đuôi khóa logo (`.png`, `.jpg`); đuôi khác trả undefined. */
function contentTypeOfKey(key: string): LogoContentType | undefined {
  const dot = key.lastIndexOf('.');
  return dot === -1 ? undefined : LOGO_CONTENT_TYPE_BY_EXTENSION.get(key.slice(dot));
}
