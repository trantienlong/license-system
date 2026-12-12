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
import type { AdminMe, AnnouncementItem } from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AnnouncementsService } from './announcements.service';
import { AnnouncementCreateDto, AnnouncementUpdateDto } from './dto/announcement.dto';

/**
 * Thông báo app (`/api/admin/announcements`, architecture 7.1; Story 3.5). Mọi người đã đăng nhập
 * (không `@Roles`): phạm vi và quyền theo vai trò nằm ở `AnnouncementsService` (STAFF chỉ thông báo
 * của mình, chỉ đối tượng `OWNER`).
 */
@Controller('admin/announcements')
@UseGuards(JwtAdminGuard, RolesGuard)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  list(@CurrentUser() me: AdminMe): Promise<AnnouncementItem[]> {
    return this.announcements.list(me);
  }

  @Get(':id')
  get(@CurrentUser() me: AdminMe, @Param('id') id: string): Promise<AnnouncementItem> {
    return this.announcements.get(me, id);
  }

  @Post()
  create(
    @CurrentUser() me: AdminMe,
    @Body() body: AnnouncementCreateDto,
  ): Promise<AnnouncementItem> {
    return this.announcements.create(me, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() me: AdminMe,
    @Param('id') id: string,
    @Body() body: AnnouncementUpdateDto,
  ): Promise<AnnouncementItem> {
    return this.announcements.update(me, id, body);
  }

  /** Luôn xóa mềm (FR-125). */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() me: AdminMe, @Param('id') id: string): Promise<void> {
    return this.announcements.remove(me, id);
  }
}
