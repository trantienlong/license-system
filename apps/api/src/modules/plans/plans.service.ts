import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type AdminMe,
  AdminRole,
  AuditAction,
  AuditEntityType,
  ErrorCode,
  type PlanCreate,
  type PlanItem,
  type PlanReorder,
  type PlanUpdate,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { CLOCK, type Clock } from '../../common/time/clock';
import { parseUuid } from '../../common/validation/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Không gian khóa advisory (khóa thứ nhất, int4) của bảng gói, để không đụng khóa advisory của tính
 * năng khác. Khóa thứ hai luôn là 0: một khóa cho cả bảng.
 */
export const PLAN_LOCK_NS = 0x50_4c_41_4e; // "PLAN"

/**
 * Xếp hàng mọi thao tác ghi lên gói: gọi đầu tiên trong transaction tương tác
 * (`prisma.$transaction(async (tx) => …)`). Khóa tự nhả khi transaction kết thúc. Một khóa cho cả
 * bảng là đủ (gói ít khi sửa) và giữ cùng lúc ba bất biến: tối đa một gói mặc định khi gia hạn
 * (không có index một phần), `sortOrder` của gói mới là max + 1, tập id của lần sắp xếp.
 */
export async function lockPlans(tx: Prisma.TransactionClient): Promise<void> {
  // pg_advisory_xact_lock trả void: dùng $executeRaw, không dùng $queryRaw.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PLAN_LOCK_NS}::int4, 0)`;
}

const PLAN_SELECT = {
  id: true,
  name: true,
  description: true,
  durationValue: true,
  durationUnit: true,
  price: true,
  maxDevices: true,
  sortOrder: true,
  isActive: true,
  isDefaultRenewal: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.PlanSelect;

type PlanRow = Prisma.PlanGetPayload<{ select: typeof PLAN_SELECT }>;

/** Thứ tự hiển thị: `sortOrder` tăng, rồi `createdAt`, `id` để thứ tự luôn xác định. */
const PLAN_ORDER: Prisma.PlanOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** Gói chưa xóa mềm. Gói đã xóa không bao giờ trả về và mọi thao tác trên nó là 404. */
const LIVE: Prisma.PlanWhereInput = { deletedAt: null };

/** Trường sửa được qua PATCH. */
type EditableFields = Required<PlanUpdate>;
type EditableKey = keyof EditableFields;
const EDITABLE_KEYS: readonly EditableKey[] = [
  'name',
  'description',
  'durationValue',
  'durationUnit',
  'price',
  'maxDevices',
  'isActive',
  'isDefaultRenewal',
];

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

/** id của URL ở dạng chữ thường như trong DB. Không phải UUID thì 404 trước khi chạm DB. */
function parsePlanId(rawId: string): string {
  const id = parseUuid(rawId);
  if (id === null) {
    throw notFound();
  }
  return id;
}

/** Điều kiện của `GET /plans`: chỉ ADMIN thấy gói ngừng bán (fail closed với vai trò khác). */
function listWhere(user: Pick<AdminMe, 'role'>): Prisma.PlanWhereInput {
  return { ...LIVE, ...(user.role === AdminRole.ADMIN ? {} : { isActive: true }) };
}

function toItem(row: PlanRow): PlanItem {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function editableFields(row: PlanRow): EditableFields {
  return {
    name: row.name,
    description: row.description,
    durationValue: row.durationValue,
    durationUnit: row.durationUnit,
    price: row.price,
    maxDevices: row.maxDevices,
    isActive: row.isActive,
    isDefaultRenewal: row.isDefaultRenewal,
  };
}

/** Các trường của `input` khác giá trị hiện tại (trường không gửi thì bỏ qua). */
function changedFields(current: EditableFields, input: PlanUpdate): Partial<EditableFields> {
  const changes: Partial<Record<EditableKey, unknown>> = {};
  for (const key of EDITABLE_KEYS) {
    const value = input[key];
    if (value !== undefined && value !== current[key]) {
      changes[key] = value;
    }
  }
  return changes as Partial<EditableFields>;
}

function pick(source: EditableFields, keys: readonly EditableKey[]): Partial<EditableFields> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Partial<EditableFields>;
}

/**
 * Hành động nhật ký theo trường thực sự đổi: chỉ `isActive` thì mở / ngừng bán, chỉ đặt cờ mặc
 * định thì `PLAN_SET_DEFAULT_RENEWAL`, còn lại `PLAN_UPDATE`.
 */
function updateAction(changes: Partial<EditableFields>, keys: readonly EditableKey[]): AuditAction {
  if (keys.length === 1 && changes.isActive !== undefined) {
    return changes.isActive ? AuditAction.PLAN_ACTIVATE : AuditAction.PLAN_DEACTIVATE;
  }
  if (keys.length === 1 && changes.isDefaultRenewal === true) {
    return AuditAction.PLAN_SET_DEFAULT_RENEWAL;
  }
  return AuditAction.PLAN_UPDATE;
}

/** `ids` là đúng tập `currentIds` (không thiếu, không thừa, không trùng, không id lạ). */
function sameIdSet(currentIds: readonly string[], ids: readonly string[]): boolean {
  const current = new Set(currentIds);
  return (
    ids.length === currentIds.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => current.has(id))
  );
}

function sameOrder(currentIds: readonly string[], ids: readonly string[]): boolean {
  return currentIds.every((id, index) => ids[index] === id);
}

/**
 * Bỏ cờ mặc định khi gia hạn của mọi gói khác `keepId`, kể cả gói đã xóa mềm (để bất biến "tối đa
 * một gói" vẫn đúng khi khôi phục gói ở Story 7.1). Trả id gói mặc định cũ, hoặc null. Gọi trong
 * `lockPlans`.
 */
async function clearDefaultRenewal(
  tx: Prisma.TransactionClient,
  keepId: string | null,
): Promise<string | null> {
  const where: Prisma.PlanWhereInput = {
    isDefaultRenewal: true,
    ...(keepId === null ? {} : { id: { not: keepId } }),
  };
  const previous = await tx.plan.findFirst({ where, orderBy: PLAN_ORDER, select: { id: true } });
  if (!previous) {
    return null;
  }
  await tx.plan.updateMany({ where, data: { isDefaultRenewal: false } });
  return previous.id;
}

/**
 * Gói dịch vụ và bảng giá (FR-30 đến FR-32). Mọi thao tác ghi chạy trong một transaction bắt đầu
 * bằng `lockPlans` và ghi đúng một dòng nhật ký (`entityType` `Plan`) trong cùng transaction; không
 * có gì đổi thì không ghi DB, không ghi nhật ký. Gói không phải dữ liệu khách nên không qua
 * `CustomerScopeService`. Không đổi `Customer.currentPlanId` (Story 2.9, 2.11) và không chạm đơn:
 * đơn đã chụp lại tên gói qua `planId`, thời hạn và giá.
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Gói chưa xóa theo thứ tự hiển thị. STAFF chỉ nhận gói đang bán. Không phân trang. */
  async list(user: Pick<AdminMe, 'role'>): Promise<PlanItem[]> {
    const rows = await this.prisma.plan.findMany({
      where: listWhere(user),
      orderBy: PLAN_ORDER,
      select: PLAN_SELECT,
    });
    return rows.map(toItem);
  }

  /**
   * Tạo gói ở cuối danh sách (`sortOrder` = max của gói chưa xóa + 1, hoặc 0). Tạo gói mặc định khi
   * gia hạn thì gói mặc định cũ tự bỏ cờ.
   */
  async create(input: PlanCreate): Promise<PlanItem> {
    const row = await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const { _max } = await tx.plan.aggregate({ where: LIVE, _max: { sortOrder: true } });
      const sortOrder = _max.sortOrder === null ? 0 : _max.sortOrder + 1;
      const setsDefault = input.isDefaultRenewal;
      const previousDefaultId = setsDefault ? await clearDefaultRenewal(tx, null) : null;
      const created = await tx.plan.create({
        data: {
          name: input.name,
          description: input.description,
          durationValue: input.durationValue,
          durationUnit: input.durationUnit,
          price: input.price,
          maxDevices: input.maxDevices,
          sortOrder,
          isActive: input.isActive,
          isDefaultRenewal: input.isDefaultRenewal,
        },
        select: PLAN_SELECT,
      });
      const item = toItem(created);
      await this.audit.log(
        {
          action: AuditAction.PLAN_CREATE,
          entityType: AuditEntityType.PLAN,
          entityId: created.id,
          ...(setsDefault && { before: { defaultRenewalPlanId: previousDefaultId } }),
          after: setsDefault ? { ...item, defaultRenewalPlanId: created.id } : item,
        },
        tx,
      );
      return created;
    });
    return toItem(row);
  }

  /**
   * Sửa các trường gửi lên của gói chưa xóa. Đặt `isDefaultRenewal: true` thì bỏ cờ của gói mặc
   * định cũ trong cùng transaction. Gói đang bán hay không, đang là mặc định hay không đều sửa được
   * (gói mặc định bị ngừng bán vẫn giữ cờ: Notes của story, phương án (a)).
   */
  async update(rawId: string, input: PlanUpdate): Promise<PlanItem> {
    const id = parsePlanId(rawId);
    const row = await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const current = await this.findLive(tx, id);
      const before = editableFields(current);
      const changes = changedFields(before, input);
      const keys = Object.keys(changes) as EditableKey[];
      if (keys.length === 0) {
        return current;
      }

      const setsDefault = changes.isDefaultRenewal === true;
      const previousDefaultId = setsDefault ? await clearDefaultRenewal(tx, id) : null;
      const { count } = await tx.plan.updateMany({ where: { ...LIVE, id }, data: changes });
      if (count === 0) {
        throw notFound();
      }
      await this.audit.log(
        {
          action: updateAction(changes, keys),
          entityType: AuditEntityType.PLAN,
          entityId: id,
          before: {
            ...pick(before, keys),
            ...(setsDefault && { defaultRenewalPlanId: previousDefaultId }),
          },
          after: { ...changes, ...(setsDefault && { defaultRenewalPlanId: id }) },
        },
        tx,
      );
      return tx.plan.findUniqueOrThrow({ where: { id }, select: PLAN_SELECT });
    });
    return toItem(row);
  }

  /**
   * Xóa mềm (FR-125): chỉ đặt `deletedAt`. Không đổi `isActive`, `isDefaultRenewal`, không chạm
   * đơn hay `Customer.currentPlanId`. Khôi phục, xóa vĩnh viễn thuộc Story 7.1.
   */
  async remove(rawId: string): Promise<void> {
    const id = parsePlanId(rawId);
    await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const deletedAt = this.clock.now();
      const { count } = await tx.plan.updateMany({ where: { ...LIVE, id }, data: { deletedAt } });
      if (count === 0) {
        throw notFound();
      }
      await this.audit.log(
        {
          action: AuditAction.PLAN_DELETE,
          entityType: AuditEntityType.PLAN,
          entityId: id,
          before: { deletedAt: null },
          after: { deletedAt },
        },
        tx,
      );
    });
  }

  /**
   * Đặt thứ tự hiển thị theo `ids` (`sortOrder` = vị trí). `ids` phải đúng tập gói chưa xóa, khác
   * thì 409 `CONFLICT` (bảng của người gọi đã cũ). Thứ tự như hiện tại thì không ghi. Trả danh sách
   * như ADMIN thấy.
   */
  async reorder(input: PlanReorder): Promise<PlanItem[]> {
    const rows = await this.prisma.$transaction(async (tx) => {
      await lockPlans(tx);
      const current = await tx.plan.findMany({
        where: LIVE,
        orderBy: PLAN_ORDER,
        select: { id: true, sortOrder: true },
      });
      const currentIds = current.map((row) => row.id);
      if (!sameIdSet(currentIds, input.ids)) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT);
      }

      if (!sameOrder(currentIds, input.ids)) {
        const sortOrders = new Map(current.map((row) => [row.id, row.sortOrder]));
        for (const [index, id] of input.ids.entries()) {
          if (sortOrders.get(id) !== index) {
            await tx.plan.update({ where: { id }, data: { sortOrder: index } });
          }
        }
        await this.audit.log(
          {
            action: AuditAction.PLAN_REORDER,
            entityType: AuditEntityType.PLAN,
            entityId: '*',
            before: { planIds: currentIds },
            after: { planIds: input.ids },
          },
          tx,
        );
      }

      return tx.plan.findMany({
        where: listWhere({ role: AdminRole.ADMIN }),
        orderBy: PLAN_ORDER,
        select: PLAN_SELECT,
      });
    });
    return rows.map(toItem);
  }

  /** Gói chưa xóa theo id (đã qua `parsePlanId`), không có thì 404. */
  private async findLive(tx: Prisma.TransactionClient, id: string): Promise<PlanRow> {
    const row = await tx.plan.findFirst({ where: { ...LIVE, id }, select: PLAN_SELECT });
    if (!row) {
      throw notFound();
    }
    return row;
  }
}
