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
  UseGuards,
} from '@nestjs/common';
import {
  type AdminMe,
  type AuditLogItem,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  type CustomerTempPassword,
  type Paginated,
} from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import {
  CustomerAuditQueryDto,
  CustomerCreateDto,
  CustomerListQueryDto,
  CustomerLockDto,
  CustomerUpdateDto,
} from './dto/customer.dto';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Không có `@Roles`: mọi người đã đăng nhập đều gọi được. Khách ngoài
 * phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404 `NOT_FOUND`.
 */
@Controller('admin/customers')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@Query() query: CustomerListQueryDto, @CurrentUser() me: AdminMe): Promise<CustomerList> {
    return this.customers.list(query, me);
  }

  /**
   * Tạo khách chưa kích hoạt; người gọi là người tạo và người phụ trách. `activation: PENDING` kèm
   * `order`: tạo cùng một đơn chờ thanh toán và trả đơn đó trong `order`.
   */
  @Post()
  create(
    @Body() body: CustomerCreateDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerCreateResult> {
    return this.customers.create(body, me);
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

  /** Trả mật khẩu tạm đúng một lần; khách phải đổi mật khẩu khi đăng nhập phần mềm. */
  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerTempPassword> {
    return this.customers.resetPassword(id, me);
  }

  /** Nhật ký của khách (dòng có `customerId` của khách), mới nhất trước. */
  @Get(':id/audit')
  audit(
    @Param('id') id: string,
    @Query() query: CustomerAuditQueryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<Paginated<AuditLogItem>> {
    return this.customers.auditLog(id, query, me);
  }
}
