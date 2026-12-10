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
  UseGuards,
} from '@nestjs/common';
import { type AdminMe, AdminRole, type PlanItem } from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { PlanCreateDto, PlanReorderDto, PlanUpdateDto } from './dto/plan.dto';
import { PlansService } from './plans.service';

/**
 * Gói (`/api/admin/plans`, architecture 7.1). `GET` cho mọi người đã đăng nhập (STAFF chỉ nhận gói
 * đang bán); route ghi chỉ ADMIN (`@Roles` đặt trên từng route, không đặt ở class).
 */
@Controller('admin/plans')
@UseGuards(JwtAdminGuard, RolesGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  list(@CurrentUser() me: AdminMe): Promise<PlanItem[]> {
    return this.plans.list(me);
  }

  @Post()
  @Roles(AdminRole.ADMIN)
  create(@Body() body: PlanCreateDto): Promise<PlanItem> {
    return this.plans.create(body);
  }

  /** Khai báo trước các route `:id`. Trả danh sách gói (như ADMIN thấy) theo thứ tự mới. */
  @Post('reorder')
  @Roles(AdminRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  reorder(@Body() body: PlanReorderDto): Promise<PlanItem[]> {
    return this.plans.reorder(body);
  }

  @Patch(':id')
  @Roles(AdminRole.ADMIN)
  update(@Param('id') id: string, @Body() body: PlanUpdateDto): Promise<PlanItem> {
    return this.plans.update(id, body);
  }

  /** Luôn xóa mềm (FR-125): đơn cũ vẫn giữ gói. */
  @Delete(':id')
  @Roles(AdminRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.plans.remove(id);
  }
}
