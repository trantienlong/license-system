import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { AdminMe, CustomerUsage, LoginEventItem, Paginated } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { CustomerLoginsQueryDto, CustomerUsageQueryDto } from './dto/stats.dto';
import { LoginsService } from './logins.service';
import { UsageService } from './usage.service';

/**
 * Thống kê của một khách (`/api/admin/customers/:id/...`, architecture 7.1): ADMIN và STAFF theo
 * phạm vi. Khách ngoài phạm vi, đã xóa, không tồn tại, id sai dạng: 404 `NOT_FOUND`. Story 6.5: tab
 * Sử dụng (`usage`); Story 6.6: tab Lịch sử đăng nhập (`logins`). Chỉ đọc, không ghi nhật ký.
 */
@Controller('admin/customers/:id')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomerStatsController {
  constructor(
    private readonly usageService: UsageService,
    private readonly loginsService: LoginsService,
  ) {}

  /** Phút và phiên mỗi ngày của 30 (mặc định) hoặc 90 ngày VN gần nhất, tổng phút và phiên. */
  @Get('usage')
  usage(
    @Param('id') id: string,
    @Query() query: CustomerUsageQueryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerUsage> {
    return this.usageService.customerUsage(me, id, query.days);
  }

  /**
   * Lượt đăng nhập phần mềm của khách (Story 6.6, FR-24), mới nhất trước, lọc `result`, phân trang
   * `{ items, total, page, pageSize }`. `format=xlsx`: file `dang-nhap` của mọi lượt khớp.
   */
  @Get('logins')
  logins(
    @Param('id') id: string,
    @Query() query: CustomerLoginsQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paginated<LoginEventItem> | void> {
    return query.format === 'xlsx'
      ? this.loginsService.exportCustomerLogins(me, id, query, res)
      : this.loginsService.customerLogins(me, id, query);
  }
}
