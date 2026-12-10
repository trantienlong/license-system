import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AuditAction,
  AuditEntityType,
  DISCOUNT_DATE_ORDER_MESSAGE,
  DISCOUNT_PLAN_UNKNOWN_MESSAGE,
  type DiscountCodeCreate,
  type DiscountCodeItem,
  type DiscountCodeUpdate,
  DiscountRejectReason,
  type DiscountType,
  type DiscountValidate,
  type DiscountValidateResult,
  ErrorCode,
  calcDiscount,
  discountValueIssue,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { endOfVnDay, startOfVnDate } from '../../common/time/vnTime';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { discountRejection } from './discount-rules';

const DISCOUNT_SELECT = {
  id: true,
  code: true,
  type: true,
  value: true,
  startsAt: true,
  endsAt: true,
  maxUses: true,
  usedCount: true,
  planIds: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.DiscountCodeSelect;

type DiscountRow = Prisma.DiscountCodeGetPayload<{ select: typeof DISCOUNT_SELECT }>;

/** Mới tạo trước, rồi `id` để thứ tự luôn xác định. */
const DISCOUNT_ORDER: Prisma.DiscountCodeOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** Mã chưa xóa mềm. Mã đã xóa không bao giờ trả về và mọi thao tác trên nó là 404. */
const LIVE = { deletedAt: null } as const satisfies Prisma.DiscountCodeWhereInput;

/** Cột sửa được qua PATCH (ngày của body đã đổi sang mốc `startsAt` / `endsAt`). Không có `usedCount`. */
interface EditableColumns {
  code: string;
  type: DiscountType;
  value: number;
  startsAt: Date | null;
  endsAt: Date | null;
  maxUses: number | null;
  planIds: string[];
  isActive: boolean;
}
type EditableKey = keyof EditableColumns;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'code',
  'type',
  'value',
  'startsAt',
  'endsAt',
  'maxUses',
  'planIds',
  'isActive',
];

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function codeTaken(): AppException {
  return new AppException(HttpStatus.CONFLICT, ErrorCode.DISCOUNT_CODE_TAKEN);
}

function validationError(field: string, message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
    fields: [{ field, message }],
  });
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

/** id của URL ở dạng chữ thường như trong DB. Không phải UUID thì 404 trước khi chạm DB. */
function parseDiscountCodeId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

/** Ngày bắt đầu: 00:00:00 giờ VN; null là không giới hạn. */
function startsAtOf(date: string | null): Date | null {
  return date === null ? null : startOfVnDate(date);
}

/** Ngày kết thúc: 23:59:59 giờ VN; null là không giới hạn. */
function endsAtOf(date: string | null): Date | null {
  return date === null ? null : endOfVnDay(date);
}

function toItem(row: DiscountRow): DiscountCodeItem {
  return {
    ...row,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function editableColumns(row: DiscountRow): EditableColumns {
  return {
    code: row.code,
    type: row.type,
    value: row.value,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    maxUses: row.maxUses,
    planIds: row.planIds,
    isActive: row.isActive,
  };
}

/** Các cột mà body PATCH đặt (trường không gửi thì không có khóa). */
function requestedColumns(input: DiscountCodeUpdate): Partial<EditableColumns> {
  return {
    ...(input.code !== undefined && { code: input.code }),
    ...(input.type !== undefined && { type: input.type }),
    ...(input.value !== undefined && { value: input.value }),
    ...(input.startDate !== undefined && { startsAt: startsAtOf(input.startDate) }),
    ...(input.endDate !== undefined && { endsAt: endsAtOf(input.endDate) }),
    ...(input.maxUses !== undefined && { maxUses: input.maxUses }),
    ...(input.planIds !== undefined && { planIds: input.planIds }),
    ...(input.isActive !== undefined && { isActive: input.isActive }),
  };
}

/** Mốc thời gian so theo `getTime`, danh sách gói so như tập, còn lại so `===`. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const set = new Set<unknown>(a);
    return new Set<unknown>(b).size === set.size && b.every((item) => set.has(item));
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

/** Chỉ `isActive` đổi thì bật / tắt mã, còn lại `DISCOUNT_CODE_UPDATE`. */
function updateAction(
  changes: Partial<EditableColumns>,
  keys: readonly EditableKey[],
): AuditAction {
  if (keys.length === 1 && changes.isActive !== undefined) {
    return changes.isActive
      ? AuditAction.DISCOUNT_CODE_ACTIVATE
      : AuditAction.DISCOUNT_CODE_DEACTIVATE;
  }
  return AuditAction.DISCOUNT_CODE_UPDATE;
}

function rejected(reason: DiscountRejectReason): DiscountValidateResult {
  return { valid: false, discountAmount: 0, reason };
}

/**
 * Mã giảm giá (FR-50). Mọi thao tác ghi chạy trong một transaction và ghi đúng một dòng nhật ký
 * (`entityType` `DiscountCode`) trong cùng transaction; không có gì đổi thì không ghi DB, không ghi
 * nhật ký. Mã duy nhất trong các mã chưa xóa (kiểm trước, index unique một phần chặn khi tranh chấp
 * → 409 `DISCOUNT_CODE_TAKEN`). `usedCount` không bao giờ bị ghi ở đây (trừ lượt: Story 2.9, hoàn
 * lượt: Story 2.11). Mã không phải dữ liệu khách nên không qua `CustomerScopeService`.
 */
@Injectable()
export class DiscountCodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Mã chưa xóa, mới tạo trước. Không phân trang (số mã nhỏ). */
  async list(): Promise<DiscountCodeItem[]> {
    const rows = await this.prisma.discountCode.findMany({
      where: LIVE,
      orderBy: DISCOUNT_ORDER,
      select: DISCOUNT_SELECT,
    });
    return rows.map(toItem);
  }

  /** Tạo mã (`usedCount` 0). Mã trùng mã chưa xóa thì 409; gói lạ hoặc đã xóa thì 400 `planIds`. */
  async create(input: DiscountCodeCreate): Promise<DiscountCodeItem> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await this.assertCodeFree(tx, input.code, null);
        await this.assertPlansExist(tx, input.planIds);
        const created = await tx.discountCode.create({
          data: {
            code: input.code,
            type: input.type,
            value: input.value,
            startsAt: startsAtOf(input.startDate),
            endsAt: endsAtOf(input.endDate),
            maxUses: input.maxUses,
            planIds: input.planIds,
            isActive: input.isActive,
          },
          select: DISCOUNT_SELECT,
        });
        await this.audit.log(
          {
            action: AuditAction.DISCOUNT_CODE_CREATE,
            entityType: AuditEntityType.DISCOUNT_CODE,
            entityId: created.id,
            after: toItem(created),
          },
          tx,
        );
        return created;
      });
      return toItem(row);
    } catch (err) {
      // Hai người tạo cùng mã một lúc: index unique một phần chặn bản thứ hai (P2002).
      if (isUniqueViolation(err)) {
        throw codeTaken();
      }
      throw err;
    }
  }

  /**
   * Sửa các trường gửi lên của mã chưa xóa. Khóa dòng mã (`SELECT … FOR UPDATE`) rồi kiểm lại trên
   * giá trị đã gộp với mã đang lưu: giá trị theo loại, thứ tự ngày, gói mới thêm còn tồn tại, mã
   * mới chưa bị dùng.
   */
  async update(rawId: string, input: DiscountCodeUpdate): Promise<DiscountCodeItem> {
    const id = parseDiscountCodeId(rawId);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "DiscountCode" WHERE id = ${id}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
        if (locked.length === 0) {
          throw notFound();
        }
        const current = await tx.discountCode.findUniqueOrThrow({
          where: { id },
          select: DISCOUNT_SELECT,
        });
        const before = editableColumns(current);
        const changes = changedColumns(before, requestedColumns(input));
        const keys = Object.keys(changes) as EditableKey[];
        if (keys.length === 0) {
          return current;
        }

        await this.assertMergedValid(tx, id, before, changes);
        const updated = await tx.discountCode.update({
          where: { id },
          data: changes,
          select: DISCOUNT_SELECT,
        });
        await this.audit.log(
          {
            action: updateAction(changes, keys),
            entityType: AuditEntityType.DISCOUNT_CODE,
            entityId: id,
            before: auditColumns(before, keys),
            after: auditColumns(changes, keys),
          },
          tx,
        );
        return updated;
      });
      return toItem(row);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw codeTaken();
      }
      throw err;
    }
  }

  /**
   * Xóa mềm (FR-125): chỉ đặt `deletedAt`. Đơn đã dùng mã vẫn giữ mã và số tiền đã giảm. Khôi phục,
   * xóa vĩnh viễn thuộc Story 7.1.
   */
  async remove(rawId: string): Promise<void> {
    const id = parseDiscountCodeId(rawId);
    await this.prisma.$transaction(async (tx) => {
      const deletedAt = this.clock.now();
      const { count } = await tx.discountCode.updateMany({
        where: { ...LIVE, id },
        data: { deletedAt },
      });
      if (count === 0) {
        throw notFound();
      }
      await this.audit.log(
        {
          action: AuditAction.DISCOUNT_CODE_DELETE,
          entityType: AuditEntityType.DISCOUNT_CODE,
          entityId: id,
          before: { deletedAt: null },
          after: { deletedAt },
        },
        tx,
      );
    });
  }

  /**
   * Kiểm tra mã cho đơn có gói `planId` (không có: đơn tự nhập thời hạn) và giá niêm yết
   * `listPrice` tại thời điểm của `CLOCK`. Chỉ đọc: không ghi DB, không ghi nhật ký, không đổi
   * `usedCount`.
   */
  async validate(input: DiscountValidate): Promise<DiscountValidateResult> {
    const row = await this.prisma.discountCode.findFirst({
      where: { ...LIVE, code: input.code },
      select: DISCOUNT_SELECT,
    });
    if (row === null) {
      return rejected(DiscountRejectReason.NOT_FOUND);
    }
    const reason = discountRejection(row, input.planId ?? null, this.clock.now());
    if (reason !== null) {
      return rejected(reason);
    }
    return { valid: true, discountAmount: calcDiscount(input.listPrice, row) };
  }

  /** 409 khi `code` đang là mã của một mã chưa xóa khác `exceptId`. */
  private async assertCodeFree(
    tx: Prisma.TransactionClient,
    code: string,
    exceptId: string | null,
  ): Promise<void> {
    const taken = await tx.discountCode.findFirst({
      where: { ...LIVE, code, ...(exceptId !== null && { id: { not: exceptId } }) },
      select: { id: true },
    });
    if (taken) {
      throw codeTaken();
    }
  }

  /** 400 `planIds` khi có gói không tồn tại hoặc đã xóa mềm. `ids` không trùng (schema). */
  private async assertPlansExist(
    tx: Prisma.TransactionClient,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const count = await tx.plan.count({ where: { id: { in: [...ids] }, deletedAt: null } });
    if (count !== ids.length) {
      throw validationError('planIds', DISCOUNT_PLAN_UNKNOWN_MESSAGE);
    }
  }

  /** Kiểm các điều kiện giữa trường trên mã sau khi gộp `changes` vào `current`. */
  private async assertMergedValid(
    tx: Prisma.TransactionClient,
    id: string,
    current: EditableColumns,
    changes: Partial<EditableColumns>,
  ): Promise<void> {
    const merged: EditableColumns = { ...current, ...changes };
    if (changes.type !== undefined || changes.value !== undefined) {
      const issue = discountValueIssue(merged.type, merged.value);
      if (issue !== null) {
        throw validationError('value', issue);
      }
    }
    if (
      (changes.startsAt !== undefined || changes.endsAt !== undefined) &&
      merged.startsAt !== null &&
      merged.endsAt !== null &&
      merged.endsAt.getTime() < merged.startsAt.getTime()
    ) {
      throw validationError('endDate', DISCOUNT_DATE_ORDER_MESSAGE);
    }
    if (changes.planIds !== undefined) {
      const kept = new Set(current.planIds);
      await this.assertPlansExist(
        tx,
        changes.planIds.filter((planId) => !kept.has(planId)),
      );
    }
    if (changes.code !== undefined) {
      await this.assertCodeFree(tx, changes.code, id);
    }
  }
}
