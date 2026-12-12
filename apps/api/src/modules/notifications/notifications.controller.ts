import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminMe,
  NotificationItem,
  NotificationLoginSummary,
  NotificationUnreadCount,
  Paginated,
} from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { NotificationListQueryDto } from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

/**
 * Thông báo web của chính người gọi (`/api/admin/notifications`, mọi người đã đăng nhập; architecture
 * 7.1). Không có `@Roles`: ADMIN cũng chỉ thấy và đánh dấu thông báo của mình. Đánh dấu đã đọc trả
 * số chưa đọc mới, cùng dạng với `unread-count` và sự kiện `notification:count`. `login-summary`
 * đếm khách trong phạm vi của người gọi (Story 5.3).
 */
@Controller('admin/notifications')
@UseGuards(JwtAdminGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @Query() query: NotificationListQueryDto,
    @CurrentUser() me: AdminMe,
  ): Promise<Paginated<NotificationItem>> {
    return this.notifications.list(me, query);
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() me: AdminMe): Promise<NotificationUnreadCount> {
    return this.notifications.unreadCount(me);
  }

  /** Số khách sắp hết hạn / vừa hết hạn trong phạm vi, cho hộp thoại khi đăng nhập (Story 5.3). */
  @Get('login-summary')
  loginSummary(@CurrentUser() me: AdminMe): Promise<NotificationLoginSummary> {
    return this.notifications.loginSummary(me);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  markAllRead(@CurrentUser() me: AdminMe): Promise<NotificationUnreadCount> {
    return this.notifications.markAllRead(me);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  markRead(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<NotificationUnreadCount> {
    return this.notifications.markRead(me, id);
  }
}
