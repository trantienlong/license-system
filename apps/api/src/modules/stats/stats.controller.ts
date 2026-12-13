import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { AdminMe, RevenueStats, UsageStats } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { RevenueQueryDto, UsageQueryDto } from './dto/stats.dto';
import { RevenueService } from './revenue.service';
import { UsageService } from './usage.service';

/**
 * Thống kê (`/api/admin/stats`, architecture 7.1): ADMIN và STAFF. Class không có `@Roles`: mọi người
 * đã đăng nhập đều gọi được; phạm vi theo vai trò nằm ở service (`CustomerScopeService`). Chỉ đọc,
 * không ghi nhật ký.
 */
@Controller('admin/stats')
@UseGuards(JwtAdminGuard, RolesGuard)
export class StatsController {
  constructor(
    private readonly revenueService: RevenueService,
    private readonly usageService: UsageService,
  ) {}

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

  /**
   * Sử dụng phần mềm (Story 6.5, FR-101): `UsageDaily` trong `from`–`to` (ngày VN, tính cả hai đầu)
   * và các phiên bắt đầu trong khoảng, của khách trong phạm vi. Lọc `planId` (gói hiện tại của
   * khách); `staffId` là người phụ trách, chỉ ADMIN (STAFF luôn là khách của chính mình, `staffId`
   * bị bỏ qua). `format=xlsx`: file `su-dung` cùng tham số, mỗi ngày một dòng.
   */
  @Get('usage')
  usage(
    @Query() query: UsageQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UsageStats | void> {
    return query.format === 'xlsx'
      ? this.usageService.exportUsage(query, me, res)
      : this.usageService.usage(query, me);
  }
}
