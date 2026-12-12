import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type AppVersionCreate,
  type AppVersionItem,
  type AppVersionUpdate,
  AuditAction,
  AuditEntityType,
  ErrorCode,
} from '@license-system/shared';
import { compareBuild } from 'semver';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { startOfVnDate } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AppUpdateConfig } from '../license/license-payload';
import { SettingsService } from '../settings/settings.service';

const APP_VERSION_SELECT = {
  id: true,
  version: true,
  releasedAt: true,
  downloadUrl: true,
  releaseNotes: true,
  createdAt: true,
} as const satisfies Prisma.AppVersionSelect;

type AppVersionRow = Prisma.AppVersionGetPayload<{ select: typeof APP_VERSION_SELECT }>;

/** Cột sửa được qua PATCH (ngày của body đã đổi sang mốc `releasedAt`). Không có `version`. */
interface EditableColumns {
  releasedAt: Date;
  downloadUrl: string;
  releaseNotes: string | null;
}
type EditableKey = keyof EditableColumns;
const EDITABLE_KEYS: readonly EditableKey[] = ['releasedAt', 'downloadUrl', 'releaseNotes'];

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function versionTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.APP_VERSION_TAKEN);
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

/** id của URL ở dạng chữ thường như trong DB. Không phải UUID thì 404 trước khi chạm DB. */
function parseAppVersionId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

function toItem(row: AppVersionRow): AppVersionItem {
  return {
    id: row.id,
    version: row.version,
    releasedAt: row.releasedAt.toISOString(),
    downloadUrl: row.downloadUrl,
    releaseNotes: row.releaseNotes,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Các cột mà body PATCH đặt (trường không gửi thì không có khóa). */
function requestedColumns(input: AppVersionUpdate): Partial<EditableColumns> {
  return {
    ...(input.releasedDate !== undefined && { releasedAt: startOfVnDate(input.releasedDate) }),
    ...(input.downloadUrl !== undefined && { downloadUrl: input.downloadUrl }),
    ...(input.releaseNotes !== undefined && { releaseNotes: input.releaseNotes }),
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  return a === b;
}

/** Các cột yêu cầu khác giá trị hiện tại. */
function changedColumns(
  current: EditableColumns,
  requested: Partial<EditableColumns>,
): Partial<EditableColumns> {
  const changes: Partial<Record<EditableKey, unknown>> = {};
  for (const key of EDITABLE_KEYS) {
    if (key in requested && !sameValue(requested[key], current[key])) {
      changes[key] = requested[key];
    }
  }
  return changes as Partial<EditableColumns>;
}

/** Giá trị cho nhật ký: mốc thời gian dạng ISO. */
function auditColumns(
  source: Partial<EditableColumns>,
  keys: readonly EditableKey[],
): Record<string, unknown> {
  return Object.fromEntries(
    keys.map((key) => {
      const value = source[key];
      return [key, value instanceof Date ? value.toISOString() : value];
    }),
  );
}

/**
 * Phiên bản app (Story 3.4, FR-115) và cấu hình phiên bản cho khối `update` của envelope (FR-71).
 * Mọi thao tác ghi chạy trong một transaction và ghi đúng một dòng nhật ký (`entityType`
 * `AppVersion`) trong cùng transaction; không có gì đổi thì không ghi DB, không ghi nhật ký. Số
 * phiên bản duy nhất (kiểm trước, unique của cột chặn khi tranh chấp → 409 `APP_VERSION_TAKEN`) và
 * không sửa được. Xóa là xóa hẳn (không có `deletedAt`, không vào thùng rác). Phiên bản không phải
 * dữ liệu khách nên không qua `CustomerScopeService`.
 */
@Injectable()
export class AppVersionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  /** Mọi phiên bản, mới nhất theo semver trước (`1.10.0` trước `1.9.0`). Không phân trang. */
  async list(): Promise<AppVersionItem[]> {
    const rows = await this.prisma.appVersion.findMany({ select: APP_VERSION_SELECT });
    return rows.sort((a, b) => compareBuild(b.version, a.version)).map(toItem);
  }

  /** Tạo phiên bản; `releasedAt` là 00:00 giờ VN của `releasedDate`. Số trùng thì 409. */
  async create(input: AppVersionCreate): Promise<AppVersionItem> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const taken = await tx.appVersion.findUnique({
          where: { version: input.version },
          select: { id: true },
        });
        if (taken) {
          throw versionTaken();
        }
        const created = await tx.appVersion.create({
          data: {
            version: input.version,
            releasedAt: startOfVnDate(input.releasedDate),
            downloadUrl: input.downloadUrl,
            releaseNotes: input.releaseNotes,
          },
          select: APP_VERSION_SELECT,
        });
        await this.audit.log(
          {
            action: AuditAction.APP_VERSION_CREATE,
            entityType: AuditEntityType.APP_VERSION,
            entityId: created.id,
            after: toItem(created),
          },
          tx,
        );
        return created;
      });
      return toItem(row);
    } catch (err) {
      // Hai người tạo cùng số phiên bản một lúc: unique của cột `version` chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw versionTaken();
      }
      throw err;
    }
  }

  /**
   * Sửa các trường gửi lên (ngày phát hành, link tải, ghi chú). Khóa dòng (`SELECT … FOR UPDATE`),
   * chỉ ghi và ghi nhật ký các trường đổi; không đổi gì thì trả dòng hiện tại.
   */
  async update(rawId: string, input: AppVersionUpdate): Promise<AppVersionItem> {
    const id = parseAppVersionId(rawId);
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await lockAppVersion(tx, id);
      const changes = changedColumns(current, requestedColumns(input));
      const keys = Object.keys(changes) as EditableKey[];
      if (keys.length === 0) {
        return current;
      }
      const updated = await tx.appVersion.update({
        where: { id },
        data: changes,
        select: APP_VERSION_SELECT,
      });
      await this.audit.log(
        {
          action: AuditAction.APP_VERSION_UPDATE,
          entityType: AuditEntityType.APP_VERSION,
          entityId: id,
          before: auditColumns(current, keys),
          after: auditColumns(changes, keys),
        },
        tx,
      );
      return updated;
    });
    return toItem(row);
  }

  /**
   * Xóa hẳn một phiên bản. Khóa dòng `AppVersion` (FOR UPDATE) trước khi đọc cấu hình `app` trong
   * cùng transaction: `PUT /settings/app` khóa dòng `Setting` rồi khóa các dòng phiên bản được chọn
   * `FOR SHARE`, nên hai thao tác xếp hàng ở dòng phiên bản (không khóa `Setting` ở đây, không vòng
   * chờ). Phiên bản đang là bản mới nhất hoặc tối thiểu: 409 `APP_VERSION_IN_USE`, không xóa.
   */
  async remove(rawId: string): Promise<void> {
    const id = parseAppVersionId(rawId);
    await this.prisma.$transaction(async (tx) => {
      const row = await lockAppVersion(tx, id);
      const config = await this.settings.get('app', tx);
      if (row.version === config.latestVersion || row.version === config.minSupportedVersion) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.APP_VERSION_IN_USE);
      }
      await tx.appVersion.delete({ where: { id }, select: { id: true } });
      await this.audit.log(
        {
          action: AuditAction.APP_VERSION_DELETE,
          entityType: AuditEntityType.APP_VERSION,
          entityId: id,
          before: toItem(row),
        },
        tx,
      );
    });
  }

  /**
   * Cấu hình phiên bản cho khối `update` của envelope (check, heartbeat, login): bản mới nhất kèm
   * link tải và ghi chú của dòng `AppVersion`, bản tối thiểu. Dòng của bản mới nhất không còn (vừa
   * bị xóa giữa hai lần đọc) thì vẫn giữ số phiên bản, link và ghi chú là null. Chỉ đọc, không khóa.
   */
  async updateConfig(): Promise<AppUpdateConfig> {
    const { latestVersion, minSupportedVersion } = await this.settings.get('app');
    if (latestVersion === null) {
      return { latest: null, min: minSupportedVersion };
    }
    const row = await this.prisma.appVersion.findUnique({
      where: { version: latestVersion },
      select: { downloadUrl: true, releaseNotes: true },
    });
    return {
      latest: {
        version: latestVersion,
        downloadUrl: row?.downloadUrl ?? null,
        releaseNotes: row?.releaseNotes ?? null,
      },
      min: minSupportedVersion,
    };
  }
}

/** Khóa dòng phiên bản `id` (FOR UPDATE) và trả cả dòng; không có thì 404. */
async function lockAppVersion(tx: Prisma.TransactionClient, id: string): Promise<AppVersionRow> {
  const [row] = await tx.$queryRaw<AppVersionRow[]>`
    SELECT "id", "version", "releasedAt", "downloadUrl", "releaseNotes", "createdAt"
    FROM "AppVersion" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (!row) {
    throw notFound();
  }
  return row;
}
