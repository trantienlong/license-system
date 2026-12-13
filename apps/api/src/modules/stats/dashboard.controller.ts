import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { AdminMe, DashboardStats } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { DashboardService } from './dashboard.service';
import { DashboardQueryDto } from './dto/dashboard.dto';

/**
 * Dashboard (`/api/admin/stats/dashboard`, Story 6.2, FR-100, architecture 7.1): ADMIN và STAFF.
 * Class không có `@Roles`: mọi người đã đăng nhập đều gọi được; phạm vi theo vai trò và cache theo
 * người gọi nằm ở service. Controller riêng (không thêm route vào `StatsController`). Chỉ đọc, không
 * ghi nhật ký.
 */
@Controller('admin/stats')
@UseGuards(JwtAdminGuard, RolesGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /**
   * Thẻ số, biểu đồ và hai danh sách nhanh trong phạm vi của người gọi. `staffId` chỉ ADMIN (STAFF
   * luôn là chính mình, `staffId` bị bỏ qua). `format=xlsx`: file `dashboard`, mỗi thẻ một dòng.
   */
  @Get('dashboard')
  dashboard(
    @Query() query: DashboardQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DashboardStats | void> {
    return query.format === 'xlsx'
      ? this.dashboardService.exportDashboard(query, me, res)
      : this.dashboardService.dashboard(query, me);
  }
}
