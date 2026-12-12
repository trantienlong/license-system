import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { AdminMe, RevenueStats } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { RevenueQueryDto } from './dto/stats.dto';
import { RevenueService } from './revenue.service';

/**
 * Thống kê (`/api/admin/stats`, architecture 7.1): ADMIN và STAFF. Class không có `@Roles`: mọi người
 * đã đăng nhập đều gọi được; phạm vi theo vai trò nằm ở service (`CustomerScopeService`). Chỉ đọc,
 * không ghi nhật ký.
 */
@Controller('admin/stats')
@UseGuards(JwtAdminGuard, RolesGuard)
export class StatsController {
  constructor(private readonly revenueService: RevenueService) {}

  /**
   * Doanh thu và số lượng bán (Story 6.3, FR-104): đơn hoàn tất trong `from`–`to` (ngày VN, tính cả
   * hai đầu), mỗi kỳ (`groupBy`) một dòng, theo gói và tổng. Lọc `planId`; `staffId` là người được
   * tính doanh số, chỉ ADMIN (STAFF luôn là chính mình, `staffId` bị bỏ qua). `format=xlsx`: file
   * `doanh-thu` cùng tham số, dòng "Tổng" ở cuối.
   */
  @Get('revenue')
  revenue(
    @Query() query: RevenueQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RevenueStats | void> {
    return query.format === 'xlsx'
      ? this.revenueService.exportRevenue(query, me, res)
      : this.revenueService.revenue(query, me);
  }
}
