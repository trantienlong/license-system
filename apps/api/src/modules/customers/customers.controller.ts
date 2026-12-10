import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { type AdminMe, type CustomerList, type CustomerListItem } from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { CustomerCreateDto, CustomerListQueryDto } from './dto/customer.dto';
import { CustomersService } from './customers.service';

/**
 * Khách hàng (`/api/admin/customers`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Không có `@Roles`: mọi người đã đăng nhập đều gọi được.
 */
@Controller('admin/customers')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@Query() query: CustomerListQueryDto, @CurrentUser() me: AdminMe): Promise<CustomerList> {
    return this.customers.list(query, me);
  }

  /** Tạo khách chưa kích hoạt; người gọi là người tạo và người phụ trách. */
  @Post()
  create(@Body() body: CustomerCreateDto, @CurrentUser() me: AdminMe): Promise<CustomerListItem> {
    return this.customers.create(body, me);
  }
}
