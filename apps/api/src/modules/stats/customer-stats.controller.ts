import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { AdminMe, CustomerUsage } from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { CustomerUsageQueryDto } from './dto/stats.dto';
import { UsageService } from './usage.service';

/**
 * Thống kê của một khách (`/api/admin/customers/:id/...`, architecture 7.1): ADMIN và STAFF theo
 * phạm vi. Khách ngoài phạm vi, đã xóa, không tồn tại, id sai dạng: 404 `NOT_FOUND`. Story 6.5: tab
 * Sử dụng (`usage`); Story 6.6 thêm lịch sử đăng nhập (`logins`) vào đây. Chỉ đọc, không ghi nhật ký.
 */
@Controller('admin/customers/:id')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomerStatsController {
  constructor(private readonly usageService: UsageService) {}

  /** Phút và phiên mỗi ngày của 30 (mặc định) hoặc 90 ngày VN gần nhất, tổng phút và phiên. */
  @Get('usage')
  usage(
    @Param('id') id: string,
    @Query() query: CustomerUsageQueryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerUsage> {
    return this.usageService.customerUsage(me, id, query.days);
  }
}
