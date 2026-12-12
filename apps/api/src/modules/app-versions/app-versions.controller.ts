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
import { AdminRole, type AppVersionItem } from '@license-system/shared';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AppVersionsService } from './app-versions.service';
import { AppVersionCreateDto, AppVersionUpdateDto } from './dto/app-version.dto';

/**
 * Phiên bản app (`/api/admin/app-versions`, architecture 7.1, Story 3.4): CRUD chỉ ADMIN. Chọn bản
 * mới nhất / tối thiểu đi qua `PUT /settings/app` (`SettingsController`).
 */
@Controller('admin/app-versions')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class AppVersionsController {
  constructor(private readonly appVersions: AppVersionsService) {}

  @Get()
  list(): Promise<AppVersionItem[]> {
    return this.appVersions.list();
  }

  @Post()
  create(@Body() body: AppVersionCreateDto): Promise<AppVersionItem> {
    return this.appVersions.create(body);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: AppVersionUpdateDto): Promise<AppVersionItem> {
    return this.appVersions.update(id, body);
  }

  /** Xóa hẳn; phiên bản đang được chọn làm bản mới nhất hoặc tối thiểu thì 409. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.appVersions.remove(id);
  }
}
