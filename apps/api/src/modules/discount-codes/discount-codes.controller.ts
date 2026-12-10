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
import {
  AdminRole,
  type DiscountCodeItem,
  type DiscountValidateResult,
} from '@license-system/shared';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { DiscountCodesService } from './discount-codes.service';
import {
  DiscountCodeCreateDto,
  DiscountCodeUpdateDto,
  DiscountValidateDto,
} from './dto/discount-code.dto';

/**
 * Mã giảm giá (`/api/admin/discount-codes`, architecture 7.1). CRUD chỉ ADMIN (`@Roles` đặt trên
 * từng route); `POST /validate` cho mọi người đã đăng nhập (người tạo đơn kiểm tra mã).
 */
@Controller('admin/discount-codes')
@UseGuards(JwtAdminGuard, RolesGuard)
export class DiscountCodesController {
  constructor(private readonly discountCodes: DiscountCodesService) {}

  @Get()
  @Roles(AdminRole.ADMIN)
  list(): Promise<DiscountCodeItem[]> {
    return this.discountCodes.list();
  }

  @Post()
  @Roles(AdminRole.ADMIN)
  create(@Body() body: DiscountCodeCreateDto): Promise<DiscountCodeItem> {
    return this.discountCodes.create(body);
  }

  /** Không ghi gì: mã bị từ chối vẫn là 200 `{ valid: false, reason }`. */
  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() body: DiscountValidateDto): Promise<DiscountValidateResult> {
    return this.discountCodes.validate(body);
  }

  @Patch(':id')
  @Roles(AdminRole.ADMIN)
  update(@Param('id') id: string, @Body() body: DiscountCodeUpdateDto): Promise<DiscountCodeItem> {
    return this.discountCodes.update(id, body);
  }

  /** Luôn xóa mềm (FR-125): đơn đã dùng mã vẫn giữ mã và số tiền đã giảm. */
  @Delete(':id')
  @Roles(AdminRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string): Promise<void> {
    return this.discountCodes.remove(id);
  }
}
