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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  RECEIPT_IMAGE_MAX_BYTES,
  type AdminMe,
  type AuditLogItem,
  type CustomerCreateResult,
  type CustomerDetail,
  type CustomerList,
  type CustomerTempPassword,
  type CustomerTrialDays,
  type Paginated,
} from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import type { MemoryFile } from '../files/uploaded-file';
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
   * `order`: tạo cùng một đơn chờ thanh toán và trả đơn đó trong `order`. `activation: ACTIVATE_NOW`
   * kèm `order`, `payment` (multipart khi có ảnh biên lai `receiptImage`, tối đa 5 MB): tạo khách,
   * đơn và xác nhận đã thu trong một transaction, trả khách đã kích hoạt và đơn đã hoàn tất.
   * `activation: TRIAL` (không `order`, `payment`): tạo khách dùng thử `license.trialDays` ngày,
   * không có đơn.
   */
  @Post()
  @UseInterceptors(
    FileInterceptor('receiptImage', { limits: { fileSize: RECEIPT_IMAGE_MAX_BYTES, files: 1 } }),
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
