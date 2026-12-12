import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  AdminRole,
  type AnnouncementCreate,
  type AnnouncementItem,
  type AnnouncementLevel,
  AnnouncementTarget,
  type AnnouncementUpdate,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  type LicenseAnnouncement,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { CLOCK, type Clock } from '../../common/time/clock';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const ANNOUNCEMENT_SELECT = {
  id: true,
  title: true,
  content: true,
  level: true,
  target: true,
  planId: true,
  createdById: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.AnnouncementSelect;

type AnnouncementRow = Prisma.AnnouncementGetPayload<{ select: typeof ANNOUNCEMENT_SELECT }>;

/** Mới tạo trước, rồi `id` để thứ tự luôn xác định. */
const ANNOUNCEMENT_ORDER: Prisma.AnnouncementOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** Thứ tự trong envelope: bắt đầu sớm trước, rồi tạo sớm trước, rồi `id`. */
const ACTIVE_ORDER: Prisma.AnnouncementOrderByWithRelationInput[] = [
  { startsAt: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** Cột sửa được qua PATCH. Không có `createdById`: người tạo không bao giờ đổi. */
interface EditableColumns {
  title: string;
  content: string;
  level: AnnouncementLevel;
  target: AnnouncementTarget;
  planId: string | null;
  startsAt: Date;
  endsAt: Date | null;
  isActive: boolean;
}
type EditableKey = keyof EditableColumns;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'title',
  'content',
  'level',
  'target',
  'planId',
  'startsAt',
  'endsAt',
  'isActive',
];

/** Khách nhận thông báo: người phụ trách hiện tại và gói đang dùng (null: chưa có gói). */
export interface AnnouncementAudience {
  ownerId: string;
  currentPlanId: string | null;
}

/** Client đọc được thông báo: `PrismaService` hoặc client của một transaction đang chạy. */
export type AnnouncementDb = Pick<Prisma.TransactionClient, 'announcement'>;

/** Client đọc tên gói và tên người tạo. */
type NamesDb = Pick<Prisma.TransactionClient, 'plan' | 'adminUser'>;

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function forbidden(): AppException {
  return new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
}

function validationError(field: string, message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
    fields: [{ field, message }],
  });
}

/** id của URL ở dạng chữ thường như trong DB. Không phải UUID thì 404 trước khi chạm DB. */
function parseAnnouncementId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

/** STAFF (và mọi vai trò khác ADMIN, fail closed) chỉ được đối tượng "Khách của tôi". */
function assertTargetAllowed(me: ScopeUser, target: AnnouncementTarget): void {
  if (me.role !== AdminRole.ADMIN && target !== AnnouncementTarget.OWNER) {
    throw forbidden();
  }
}

/** `endsAt` phải sau `startsAt` (null là không hết hạn). */
function assertTimeOrder(startsAt: Date, endsAt: Date | null): void {
  if (endsAt !== null && endsAt.getTime() <= startsAt.getTime()) {
    throw validationError('endsAt', ANNOUNCEMENT_TIME_ORDER_MESSAGE);
  }
}

function editableColumns(row: AnnouncementRow): EditableColumns {
  return {
    title: row.title,
    content: row.content,
    level: row.level,
    target: row.target,
    planId: row.planId,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    isActive: row.isActive,
  };
}

/** Các cột mà body PATCH đặt (trường không gửi thì không có khóa). */
function requestedColumns(input: AnnouncementUpdate): Partial<EditableColumns> {
  return {
    ...(input.title !== undefined && { title: input.title }),
    ...(input.content !== undefined && { content: input.content }),
    ...(input.level !== undefined && { level: input.level }),
    ...(input.target !== undefined && { target: input.target }),
    ...(input.planId !== undefined && { planId: input.planId }),
    ...(input.startsAt !== undefined && { startsAt: new Date(input.startsAt) }),
    ...(input.endsAt !== undefined && {
      endsAt: input.endsAt === null ? null : new Date(input.endsAt),
    }),
    ...(input.isActive !== undefined && { isActive: input.isActive }),
  };
}

/** Mốc thời gian so theo `getTime`, còn lại so `===`. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  return a === b;
}

/** Các cột của `merged` khác giá trị hiện tại. */
function changedColumns(
  current: EditableColumns,
  merged: EditableColumns,
): Partial<EditableColumns> {
  const changes: Partial<Record<EditableKey, unknown>> = {};
  for (const key of EDITABLE_KEYS) {
    if (!sameValue(merged[key], current[key])) {
      changes[key] = merged[key];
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

/** Chỉ `isActive` đổi thì bật / tắt, còn lại `ANNOUNCEMENT_UPDATE`. */
function updateAction(
  changes: Partial<EditableColumns>,
  keys: readonly EditableKey[],
): AuditAction {
  if (keys.length === 1 && changes.isActive !== undefined) {
    return changes.isActive
      ? AuditAction.ANNOUNCEMENT_ACTIVATE
      : AuditAction.ANNOUNCEMENT_DEACTIVATE;
  }
  return AuditAction.ANNOUNCEMENT_UPDATE;
}

/**
 * Thông báo app (Story 3.5, FR-110, FR-111, FR-72). Phạm vi admin lấy từ
 * `CustomerScopeService.announcementWhere` (AGENTS.md quy tắc 1): STAFF chỉ thấy và thao tác thông
 * báo do chính mình tạo, ngoài phạm vi / đã xóa / id lạ là 404; STAFF chỉ được đối tượng `OWNER`
 * (khác thì 403, không ghi gì). Mọi thao tác ghi chạy trong một transaction và ghi đúng một dòng
 * nhật ký (`entityType` `Announcement`) trong cùng transaction; không có gì đổi thì không ghi DB,
 * không ghi nhật ký. Không phân trang (số thông báo nhỏ, như mã giảm giá).
 *
 * `activeFor` dùng cho envelope của login, check, heartbeat (không phải dữ liệu admin nên không qua
 * phạm vi): thông báo đang hiệu lực khớp khách, lọc ở DB bằng một truy vấn.
 */
@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Thông báo chưa xóa trong phạm vi của `me`, mới tạo trước. */
  async list(me: ScopeUser): Promise<AnnouncementItem[]> {
    const rows = await this.prisma.announcement.findMany({
      where: this.scope.announcementWhere(me),
      orderBy: ANNOUNCEMENT_ORDER,
      select: ANNOUNCEMENT_SELECT,
    });
    return this.toItems(this.prisma, rows);
  }

  /** Một thông báo trong phạm vi. Ngoài phạm vi, đã xóa, id lạ hoặc không phải UUID: 404. */
  async get(me: ScopeUser, rawId: string): Promise<AnnouncementItem> {
    const id = parseAnnouncementId(rawId);
    const row = await this.prisma.announcement.findFirst({
      where: this.scope.announcementWhere(me, { id }),
      select: ANNOUNCEMENT_SELECT,
    });
    if (!row) {
      throw notFound();
    }
    return this.toItem(this.prisma, row);
  }

  /**
   * Tạo thông báo của `me` (`createdById` luôn là người gọi). STAFF với đối tượng khác `OWNER`: 403.
   * `startsAt` vắng là `CLOCK`; `endsAt` phải sau `startsAt`; `PLAN` cần gói còn tồn tại (400
   * `planId`), đối tượng khác lưu `planId` null.
   */
  async create(me: ScopeUser, input: AnnouncementCreate): Promise<AnnouncementItem> {
    assertTargetAllowed(me, input.target);
    const startsAt = input.startsAt ? new Date(input.startsAt) : this.clock.now();
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    assertTimeOrder(startsAt, endsAt);
    const planId = input.target === AnnouncementTarget.PLAN ? (input.planId ?? null) : null;
    if (input.target === AnnouncementTarget.PLAN && planId === null) {
      throw validationError('planId', ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE);
    }

    return this.prisma.$transaction(async (tx) => {
      if (planId !== null) {
        await this.assertPlanExists(tx, planId);
      }
      const created = await tx.announcement.create({
        data: {
          title: input.title,
          content: input.content,
          level: input.level,
          target: input.target,
          planId,
          createdById: me.id,
          startsAt,
          endsAt,
          isActive: input.isActive,
        },
        select: ANNOUNCEMENT_SELECT,
      });
      const item = await this.toItem(tx, created);
      await this.audit.log(
        {
          action: AuditAction.ANNOUNCEMENT_CREATE,
          entityType: AuditEntityType.ANNOUNCEMENT,
          entityId: created.id,
          after: item,
        },
        tx,
      );
      return item;
    });
  }

  /**
   * Sửa các trường gửi lên của thông báo trong phạm vi. Khóa dòng (`SELECT … FOR UPDATE`), đọc lại
   * theo phạm vi (không thấy: 404), gộp body với dòng đang lưu rồi kiểm trên giá trị đã gộp: STAFF
   * chỉ `OWNER` (403), `planId` null khi đối tượng khác `PLAN`, `PLAN` cần gói (400 `planId`), đổi
   * đối tượng / gói thì gói phải còn tồn tại, đổi mốc thì `endsAt` phải sau `startsAt`.
   */
  async update(me: ScopeUser, rawId: string, input: AnnouncementUpdate): Promise<AnnouncementItem> {
    const id = parseAnnouncementId(rawId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Announcement" WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.announcement.findFirst({
        where: this.scope.announcementWhere(me, { id }),
        select: ANNOUNCEMENT_SELECT,
      });
      if (!current) {
        throw notFound();
      }
      const before = editableColumns(current);
      const merged: EditableColumns = { ...before, ...requestedColumns(input) };
      assertTargetAllowed(me, merged.target);
      if (merged.target !== AnnouncementTarget.PLAN) {
        merged.planId = null;
      } else if (merged.planId === null) {
        throw validationError('planId', ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE);
      }

      const changes = changedColumns(before, merged);
      const keys = Object.keys(changes) as EditableKey[];
      if (keys.length === 0) {
        return this.toItem(tx, current);
      }
      if (('target' in changes || 'planId' in changes) && merged.planId !== null) {
        await this.assertPlanExists(tx, merged.planId);
      }
      if ('startsAt' in changes || 'endsAt' in changes) {
        assertTimeOrder(merged.startsAt, merged.endsAt);
      }

      const updated = await tx.announcement.update({
        where: { id },
        data: changes,
        select: ANNOUNCEMENT_SELECT,
      });
      await this.audit.log(
        {
          action: updateAction(changes, keys),
          entityType: AuditEntityType.ANNOUNCEMENT,
          entityId: id,
          before: auditColumns(before, keys),
          after: auditColumns(changes, keys),
        },
        tx,
      );
      return this.toItem(tx, updated);
    });
  }

  /**
   * Xóa mềm (FR-125): chỉ đặt `deletedAt` trên thông báo trong phạm vi (không thấy: 404). Khôi
   * phục, xóa vĩnh viễn thuộc Story 7.1.
   */
  async remove(me: ScopeUser, rawId: string): Promise<void> {
    const id = parseAnnouncementId(rawId);
    await this.prisma.$transaction(async (tx) => {
      const deletedAt = this.clock.now();
      const { count } = await tx.announcement.updateMany({
        where: this.scope.announcementWhere(me, { id }),
        data: { deletedAt },
      });
      if (count === 0) {
        throw notFound();
      }
      await this.audit.log(
        {
          action: AuditAction.ANNOUNCEMENT_DELETE,
          entityType: AuditEntityType.ANNOUNCEMENT,
          entityId: id,
          before: { deletedAt: null },
          after: { deletedAt },
        },
        tx,
      );
    });
  }

  /**
   * Thông báo đang hiệu lực khớp khách cho envelope (architecture 8.1, FR-72), một truy vấn có điều
   * kiện ở DB. Đang hiệu lực: chưa xóa mềm, đang bật, `startsAt <= now`, `endsAt` null hoặc sau
   * `now`. Khớp: `ALL`; `PLAN` của gói khách đang dùng (chỉ khi khách có gói); `OWNER` do người phụ
   * trách hiện tại của khách tạo. Sắp `startsAt`, `createdAt`, `id` tăng dần, không giới hạn số
   * lượng. Mỗi phần tử đúng thứ tự khóa `LICENSE_ANNOUNCEMENT_KEYS`.
   */
  async activeFor(
    { ownerId, currentPlanId }: AnnouncementAudience,
    now: Date,
    db: AnnouncementDb = this.prisma,
  ): Promise<LicenseAnnouncement[]> {
    const rows = await db.announcement.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        startsAt: { lte: now },
        AND: [
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          {
            OR: [
              { target: AnnouncementTarget.ALL },
              ...(currentPlanId
                ? [{ target: AnnouncementTarget.PLAN, planId: currentPlanId }]
                : []),
              { target: AnnouncementTarget.OWNER, createdById: ownerId },
            ],
          },
        ],
      },
      orderBy: ACTIVE_ORDER,
      select: { id: true, title: true, content: true, level: true },
    });
    return rows.map(({ id, title, content, level }) => ({ id, title, content, level }));
  }

  /** 400 `planId` khi gói không tồn tại hoặc đã xóa mềm. */
  private async assertPlanExists(tx: Prisma.TransactionClient, planId: string): Promise<void> {
    const count = await tx.plan.count({ where: { id: planId, deletedAt: null } });
    if (count === 0) {
      throw validationError('planId', ANNOUNCEMENT_PLAN_UNKNOWN_MESSAGE);
    }
  }

  private async toItem(db: NamesDb, row: AnnouncementRow): Promise<AnnouncementItem> {
    const [item] = await this.toItems(db, [row]);
    return item!;
  }

  /**
   * Dòng thành phần tử API: thêm tên gói và tên người tạo (đọc theo tập id, kể cả gói / người đã
   * xóa mềm, vì bảng không có quan hệ Prisma), mốc thời gian dạng ISO.
   */
  private async toItems(
    db: NamesDb,
    rows: readonly AnnouncementRow[],
  ): Promise<AnnouncementItem[]> {
    if (rows.length === 0) {
      return [];
    }
    const planIds = [...new Set(rows.flatMap((row) => (row.planId === null ? [] : [row.planId])))];
    const creatorIds = [...new Set(rows.map((row) => row.createdById))];
    const plans =
      planIds.length === 0
        ? []
        : await db.plan.findMany({
            where: { id: { in: planIds } },
            select: { id: true, name: true },
          });
    const creators = await db.adminUser.findMany({
      where: { id: { in: creatorIds } },
      select: { id: true, fullName: true },
    });
    const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));
    const creatorNames = new Map(creators.map((user) => [user.id, user.fullName]));
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      content: row.content,
      level: row.level,
      target: row.target,
      planId: row.planId,
      planName: row.planId === null ? null : (planNames.get(row.planId) ?? null),
      createdById: row.createdById,
      createdByName: creatorNames.get(row.createdById) ?? '',
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
}
