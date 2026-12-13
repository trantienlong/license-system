import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type AdminMe, AdminRole, type TrashList } from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { TrashListQueryDto, TrashParamsDto } from './dto/trash.dto';
import { TrashService } from './trash.service';

/**
 * Thùng rác (`/api/admin/trash`, Story 7.1, architecture 7.1). Class không có `@Roles`: ADMIN và
 * STAFF xem, khôi phục (STAFF chỉ `type=customer`, khách mình phụ trách; loại khác 403); xóa vĩnh
 * viễn có `@Roles(ADMIN)` (STAFF nhận 403 trước mọi kiểm tra khác). `type` thiếu hoặc sai: 400
 * `VALIDATION_ERROR`; bản ghi ngoài phạm vi, chưa xóa, không có, id sai dạng: 404 `NOT_FOUND`.
 */
@Controller('admin/trash')
@UseGuards(JwtAdminGuard, RolesGuard)
export class TrashController {
  constructor(private readonly trash: TrashService) {}

  /** Bản ghi đã xóa mềm của `type`, xóa sau đứng trước; `format=xlsx`: file `thung-rac`. */
  @Get()
  list(
    @Query() query: TrashListQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TrashList | void> {
    return query.format === 'xlsx' ? this.trash.export(query, me, res) : this.trash.list(query, me);
  }

  /** Khôi phục về nguyên trạng; 204. */
  @Post(':type/:id/restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  restore(@Param() params: TrashParamsDto, @CurrentUser() me: AdminMe): Promise<void> {
    return this.trash.restore(params, me);
  }

  /** Xóa vĩnh viễn (chỉ ADMIN); 204. Còn bị trỏ tới: 409, bản ghi vẫn ở thùng rác. */
  @Delete(':type/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(AdminRole.ADMIN)
  purge(@Param() params: TrashParamsDto, @CurrentUser() me: AdminMe): Promise<void> {
    return this.trash.purge(params, me);
  }
}
