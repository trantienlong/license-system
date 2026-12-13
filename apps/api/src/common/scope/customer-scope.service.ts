import { HttpStatus, Injectable } from '@nestjs/common';
import { type AdminMe, AdminRole, ErrorCode } from '@license-system/shared';
import { type Customer, type Order, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';
import { parseUuid } from '../validation/uuid';

/** Người gọi: chỉ cần id và vai trò để dựng phạm vi. */
export type ScopeUser = Pick<AdminMe, 'id' | 'role'>;

export interface CustomerScopeOptions {
  /**
   * Gồm cả bản ghi đã xóa mềm (khách; thông báo app với `announcementWhere`; khách của đơn với
   * `orderWhere`). Chỉ dùng cho thùng rác (Story 7.1). Điều kiện người phụ trách / người tạo giữ
   * nguyên.
   */
  includeDeleted?: boolean;
}

/** Một lỗi duy nhất cho ngoài phạm vi, đã xóa, không tồn tại, sai dạng: không lộ bản ghi có tồn tại. */
function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

/**
 * Phạm vi dữ liệu theo vai trò (architecture 6.3, AGENTS.md quy tắc 1). Mọi truy vấn và thao tác
 * dính tới khách, đơn, dữ liệu treo dưới khách và thông báo app lấy điều kiện ở đây.
 * - Chỉ ADMIN thấy mọi khách; vai trò khác chỉ thấy khách có `ownerId = user.id` (fail closed).
 * - Mặc định loại khách đã xóa mềm. Đơn chỉ thấy khi khách của đơn trong phạm vi.
 * - Ngoài phạm vi trả 404 `NOT_FOUND`, giống hệt id không tồn tại (không trả 403).
 * Điều kiện là object Prisma thường, dùng được với cả `tx` của transaction.
 */
@Injectable()
export class CustomerScopeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Điều kiện khách trong phạm vi của `user`, ghép với `extra` bằng `AND`: `extra` chỉ thu hẹp,
   * không bao giờ đè được `ownerId` hay `deletedAt` của phạm vi.
   */
  customerWhere(
    user: ScopeUser,
    extra: Prisma.CustomerWhereInput = {},
    opts: CustomerScopeOptions = {},
  ): Prisma.CustomerWhereInput {
    const scope: Prisma.CustomerWhereInput = {
      ...(opts.includeDeleted ? {} : { deletedAt: null }),
      ...(user.role === AdminRole.ADMIN ? {} : { ownerId: user.id }),
    };
    return { AND: [scope, extra] };
  }

  /**
   * Người phụ trách (`Customer.ownerId`) mà thống kê theo khách được lọc theo (lịch hết hạn, danh sách
   * sắp / đã hết hạn; Story 6.4, architecture 6.3, mục 10). ADMIN: `staffId` tùy chọn, không có thì
   * `null` (mọi khách). Vai trò khác luôn là chính mình, `staffId` bị bỏ qua (fail closed như
   * `customerWhere`). Dùng kèm `customerWhere` (hoặc `deletedAt IS NULL` ở SQL thô): giá trị này chỉ
   * thu hẹp, không thay phạm vi.
   */
  customerOwnerId(user: ScopeUser, staffId?: string): string | null {
    return user.role === AdminRole.ADMIN ? (staffId ?? null) : user.id;
  }

  /**
   * Điều kiện thông báo app trong phạm vi (Story 3.5): chưa xóa mềm (trừ khi `includeDeleted`, chỉ
   * cho thùng rác); vai trò khác ADMIN chỉ thông báo do chính mình tạo (`createdById = user.id`,
   * fail closed như `customerWhere`). Ghép với `extra` bằng `AND`: `extra` chỉ thu hẹp, không đè
   * được `createdById` hay `deletedAt`.
   */
  announcementWhere(
    user: ScopeUser,
    extra: Prisma.AnnouncementWhereInput = {},
    opts: CustomerScopeOptions = {},
  ): Prisma.AnnouncementWhereInput {
    const scope: Prisma.AnnouncementWhereInput = {
      ...(opts.includeDeleted ? {} : { deletedAt: null }),
      ...(user.role === AdminRole.ADMIN ? {} : { createdById: user.id }),
    };
    return { AND: [scope, extra] };
  }

  /**
   * Người được tính doanh số (`Order.creditedToId`) mà thống kê tính từ đơn hoàn tất được lọc theo
   * (doanh thu, số đơn, hoa hồng; architecture 6.3, mục 10; ngoại lệ AGENTS.md quy tắc 1: chỉ trả số
   * tổng hợp). ADMIN: `staffId` tùy chọn, không có thì `null` (mọi đơn, kể cả đơn không gắn ai). Vai
   * trò khác luôn là chính mình, `staffId` bị bỏ qua (fail closed như `customerWhere`).
   */
  creditedStaffId(user: ScopeUser, staffId?: string): string | null {
    return user.role === AdminRole.ADMIN ? (staffId ?? null) : user.id;
  }

  /**
   * Điều kiện phạm vi khách cho SQL thô của thống kê (Story 6.5; 6.6, 6.7 dùng lại), trên bảng
   * `"Customer"` đặt alias cố định `c`: chưa xóa mềm; ADMIN lọc người phụ trách theo `staffId` nếu có
   * (không có thì mọi khách), vai trò khác luôn chỉ khách của chính mình, `staffId` bị bỏ qua (fail
   * closed như `customerWhere`). Giá trị đi bằng tham số, không nối chuỗi.
   */
  customerScopeSql(user: ScopeUser, staffId?: string): Prisma.Sql {
    const ownerId = user.role === AdminRole.ADMIN ? (staffId ?? null) : user.id;
    return Prisma.sql`c."deletedAt" IS NULL AND (${ownerId}::uuid IS NULL OR c."ownerId" = ${ownerId}::uuid)`;
  }

  /**
   * Người gọi có thấy dữ liệu không gắn được với khách nào không (Story 6.6: lượt đăng nhập sai
   * username, `LoginEvent.customerId` null). Chỉ ADMIN không lọc theo nhân viên (`staffId` không có):
   * lọc theo người phụ trách thì dòng không có khách không thuộc ai. Vai trò khác luôn false, kể cả
   * khi gửi `staffId` (fail closed như `customerScopeSql`).
   */
  seesUnknownCustomer(user: ScopeUser, staffId?: string): boolean {
    return user.role === AdminRole.ADMIN && staffId === undefined;
  }

  /**
   * Điều kiện đơn trong phạm vi: khách của đơn trong phạm vi (chưa xóa mềm, trừ khi
   * `includeDeleted`: kể cả đơn của khách đã xóa mềm, chỉ cho thùng rác).
   */
  orderWhere(
    user: ScopeUser,
    extra: Prisma.OrderWhereInput = {},
    opts: CustomerScopeOptions = {},
  ): Prisma.OrderWhereInput {
    return { AND: [{ customer: this.customerWhere(user, {}, opts) }, extra] };
  }

  /** Khách trong phạm vi theo id của URL. Sai dạng UUID thì 404 trước khi chạm DB. */
  async findCustomerOrThrow(user: ScopeUser, rawId: string): Promise<Customer> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    const customer = await this.prisma.customer.findFirst({
      where: this.customerWhere(user, { id }),
    });
    if (!customer) {
      throw notFound();
    }
    return customer;
  }

  /** Đơn trong phạm vi theo id của URL. Sai dạng UUID thì 404 trước khi chạm DB. */
  async findOrderOrThrow(user: ScopeUser, rawId: string): Promise<Order> {
    const id = parseUuid(rawId);
    if (id === null) {
      throw notFound();
    }
    const order = await this.prisma.order.findFirst({ where: this.orderWhere(user, { id }) });
    if (!order) {
      throw notFound();
    }
    return order;
  }

  /**
   * Cho khách đã tải bằng đường khác (ví dụ `SELECT … FOR UPDATE`): không có, đã xóa mềm, hoặc
   * người gọi không phải ADMIN và không phụ trách khách thì 404 như `findCustomerOrThrow`.
   * Gọi qua biến có chú thích kiểu tường minh (TS2775), ví dụ field inject qua constructor.
   */
  assertCanManage<T extends { ownerId: string; deletedAt: Date | null }>(
    user: ScopeUser,
    customer: T | null | undefined,
  ): asserts customer is T {
    if (!customer || customer.deletedAt !== null) {
      throw notFound();
    }
    if (user.role !== AdminRole.ADMIN && customer.ownerId !== user.id) {
      throw notFound();
    }
  }
}
