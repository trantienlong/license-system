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
  UseGuards,
} from '@nestjs/common';
import {
  type AdminMe,
  AdminRole,
  type Paginated,
  type StaffItem,
  type StaffTempPassword,
} from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { StaffCreateDto, StaffListQueryDto, StaffUpdateDto } from './dto/staff.dto';
import { StaffService } from './staff.service';

/**
 * Nhân viên (`/api/admin/staff`, chỉ ADMIN; architecture 7.1). Chỉ quản lý tài khoản STAFF: Admin
 * tạo bằng CLI. Không có route đổi vai trò hay username.
 */
@Controller('admin/staff')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  /** Danh sách nhân viên; `format=xlsx` (Story 6.1): file `nhan-vien`, bỏ qua phân trang. */
  @Get()
  list(
    @Query() query: StaffListQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paginated<StaffItem> | void> {
    return query.format === 'xlsx' ? this.staff.export(me, res) : this.staff.list(query, me);
  }

  @Post()
  create(@Body() body: StaffCreateDto, @CurrentUser() me: AdminMe): Promise<StaffItem> {
    return this.staff.create(body, me.id);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<StaffItem> {
    return this.staff.get(id, me);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: StaffUpdateDto,
    @CurrentUser() me: AdminMe,
  ): Promise<StaffItem> {
    return this.staff.update(id, body, me);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<void> {
    return this.staff.remove(id, me);
  }

  /** Trả mật khẩu tạm đúng một lần; nhân viên phải đổi mật khẩu khi đăng nhập. */
  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Param('id') id: string): Promise<StaffTempPassword> {
    return this.staff.resetPassword(id);
  }
}
