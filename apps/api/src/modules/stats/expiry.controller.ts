import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { AdminMe, ExpiringList, ExpiryCalendar } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { ExpiringQueryDto, ExpiryCalendarQueryDto } from './dto/expiry.dto';
import { ExpiryService } from './expiry.service';

/**
 * Lịch hết hạn (`/api/admin/stats`, Story 6.4, FR-105, architecture 7.1): ADMIN và STAFF. Class không
 * có `@Roles`: mọi người đã đăng nhập đều gọi được; phạm vi theo vai trò nằm ở service
 * (`CustomerScopeService`). Chỉ đọc, không ghi nhật ký.
 */
@Controller('admin/stats')
@UseGuards(JwtAdminGuard, RolesGuard)
export class ExpiryController {
  constructor(private readonly expiryService: ExpiryService) {}

  /**
   * Số khách hết hạn theo từng ngày VN của `month` (chỉ ngày có khách, kể cả khách bị khóa).
   * `staffId` là người phụ trách, chỉ ADMIN (STAFF luôn là chính mình, `staffId` bị bỏ qua).
   */
  @Get('expiry-calendar')
  calendar(
    @Query() query: ExpiryCalendarQueryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<ExpiryCalendar> {
    return this.expiryService.calendar(query, me);
  }

  /**
   * Khách sắp / đã hết hạn của tab `range` (`today`, `warn`, `7d`, `30d`, `expired`), phân trang, dòng
   * như danh sách khách. `staffId` chỉ ADMIN. `format=xlsx`: file `lich-het-han` cùng tab và thứ tự,
   * không phân trang.
   */
  @Get('expiring')
  expiring(
    @Query() query: ExpiringQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ExpiringList | void> {
    return query.format === 'xlsx'
      ? this.expiryService.exportExpiring(query, me, res)
      : this.expiryService.expiring(query, me);
  }
}
