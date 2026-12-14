import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AdminRole,
  RECEIPT_IMAGE_MAX_BYTES,
  type AdminMe,
  type AuditLogItem,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  type CustomerTempPassword,
  type CustomerTransferOwnerResult,
  type CustomerTrialDays,
  type OrderListItem,
  type Paginated,
} from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { uploadLimits } from '../../common/validation/multipart';
import type { MemoryFile } from '../files/uploaded-file';
import { CustomerOrdersQueryDto } from '../orders/dto/order.dto';
import { OrderListService } from '../orders/order-list.service';
import {
  CustomerAuditQueryDto,
  CustomerCreateDto,
  CustomerListQueryDto,
  CustomerLockDto,
  CustomerSetExpiryDto,
  CustomerTransferOwnerDto,
  CustomerUpdateDto,
} from './dto/customer.dto';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Class không có `@Roles`: mọi người đã đăng nhập đều gọi được, trừ các
 * route có `@Roles(ADMIN)` riêng (đặt hạn tùy chỉnh, chuyển người phụ trách; STAFF nhận 403 trước khi
 * body được kiểm). Khách ngoài phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404 `NOT_FOUND`.
 * Các danh sách nhận `format=xlsx` (Story 6.1): cùng bộ lọc, phạm vi và lỗi, trả file Excel thay cho
 * JSON (ghi thẳng vào response, `@Res({ passthrough: true })`).
 */
@Controller('admin/customers')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly orderList: OrderListService,
  ) {}

  /** Danh sách khách; `format=xlsx`: file `khach-hang` (kèm `ids` để xuất các khách đã chọn). */
  @Get()
  list(
    @Query() query: CustomerListQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CustomerList | void> {
    return query.format === 'xlsx'
      ? this.customers.export(query, me, res)
      : this.customers.list(query, me);
  }

  /**
   * Tạo khách chưa kích hoạt; người gọi là người tạo và người phụ trách. `activation: PENDING` kèm
   * `order`: tạo cùng một đơn chờ thanh toán và trả đơn đó trong `order`. `activation: ACTIVATE_NOW`
   * kèm `order`, `payment` (multipart khi có ảnh biên lai `receiptImage`, tối đa 5 MB): tạo khách,
   * đơn và xác nhận đã thu trong một transaction, trả khách đã kích hoạt và đơn đã hoàn tất.
   * `activation: TRIAL` (không `order`, `payment`): tạo khách dùng thử `license.trialDays` ngày,
   * không có đơn.
   */
  @Post()
  @UseInterceptors(
    FileInterceptor('receiptImage', { limits: uploadLimits(RECEIPT_IMAGE_MAX_BYTES) }),
  )
  create(
    @Body() body: CustomerCreateDto,
    @UploadedFile() file: MemoryFile | undefined,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerCreateResult> {
    return this.customers.create(body, me, file);
  }

  /**
   * `{ trialDays }` của cấu hình License, cho nhãn "Dùng thử N ngày" của Drawer Tạo khách (Story
   * 2.10). Route tĩnh: phải khai báo trước `:id`.
   */
  @Get('trial-days')
  trialDays(): Promise<CustomerTrialDays> {
    return this.customers.trialDays();
  }

  /**
   * Chuyển người phụ trách của 1 đến 100 khách sang một STAFF đang hoạt động, chưa xóa (Story 2.11,
   * FR-13), trong một transaction; người tạo khách giữ nguyên. Trả `{ transferred }` (không tính khách
   * đã thuộc nhân viên nhận). Nhân viên nhận không hợp lệ: 400 ở `toStaffId`; một khách không có
   * hoặc đã xóa: 404, không khách nào đổi. Route tĩnh: khai báo trước `:id`.
   */
  @Post('transfer-owner')
  @HttpCode(HttpStatus.OK)
  @Roles(AdminRole.ADMIN)
  transferOwner(
    @Body() body: CustomerTransferOwnerDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerTransferOwnerResult> {
    return this.customers.transferOwner(body, me);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<CustomerDetail> {
    return this.customers.get(id, me);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: CustomerUpdateDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerDetail> {
    return this.customers.update(id, body, me);
  }

  /** Xóa mềm. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<void> {
    return this.customers.remove(id, me);
  }

  @Post(':id/lock')
  @HttpCode(HttpStatus.OK)
  lock(
    @Param('id') id: string,
    @Body() body: CustomerLockDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerDetail> {
    return this.customers.lock(id, body, me);
  }

  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  unlock(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<CustomerDetail> {
    return this.customers.unlock(id, me);
  }

  /**
   * Đặt hạn tùy chỉnh (Story 2.11, FR-47): hạn mới là 23:59:59 giờ VN của `expiryDate`, được chọn
   * ngày đã qua (khách hết hạn ngay). Trả chi tiết khách.
   */
  @Post(':id/set-expiry')
  @HttpCode(HttpStatus.OK)
  @Roles(AdminRole.ADMIN)
  setExpiry(
    @Param('id') id: string,
    @Body() body: CustomerSetExpiryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerDetail> {
    return this.customers.setExpiry(id, body, me);
  }

  /** Trả mật khẩu tạm đúng một lần; khách phải đổi mật khẩu khi đăng nhập phần mềm. */
  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerTempPassword> {
    return this.customers.resetPassword(id, me);
  }

  /**
   * Nhật ký của khách (dòng có `customerId` của khách), mới nhất trước; `format=xlsx`: file
   * `nhat-ky`.
   */
  @Get(':id/audit')
  audit(
    @Param('id') id: string,
    @Query() query: CustomerAuditQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paginated<AuditLogItem> | void> {
    return query.format === 'xlsx'
      ? this.customers.exportAuditLog(id, me, res)
      : this.customers.auditLog(id, query, me);
  }

  /**
   * Lịch sử giao dịch của khách (Story 2.12, FR-51): mọi đơn của khách, mới nhất trước, có phân trang,
   * cùng dạng dòng của `GET /orders`. Chỉ đọc. `format=xlsx`: file `don-hang`.
   */
  @Get(':id/orders')
  orders(
    @Param('id') id: string,
    @Query() query: CustomerOrdersQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paginated<OrderListItem> | void> {
    return query.format === 'xlsx'
      ? this.orderList.exportForCustomer(id, me, res)
      : this.orderList.listForCustomer(id, query, me);
  }
}
