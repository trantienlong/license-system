import { Controller, Get, UseGuards } from '@nestjs/common';
import { AdminRole, type Bank } from '@license-system/shared';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { BANKS } from './banks';

/** `GET /api/admin/banks`: danh sách ngân hàng cho ô chọn ngân hàng của trang Cấu hình (chỉ ADMIN). */
@Controller('admin/banks')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class BanksController {
  @Get()
  list(): readonly Readonly<Bank>[] {
    return BANKS;
  }
}
