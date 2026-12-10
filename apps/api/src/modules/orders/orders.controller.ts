import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { type AdminMe, type OrderItem, type OrderQuoteResult } from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { OrderCreateDto, OrderQuoteDto } from './dto/order.dto';
import { OrdersService } from './orders.service';

/**
 * Đơn hàng (`/api/admin/orders`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Không có `@Roles`: mọi người đã đăng nhập đều gọi được. Khách hoặc đơn
 * ngoài phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404 `NOT_FOUND`.
 */
@Controller('admin/orders')
@UseGuards(JwtAdminGuard, RolesGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Báo giá: không ghi gì. Mã giảm giá không dùng được thì 422 `DISCOUNT_INVALID`. */
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  quote(@Body() body: OrderQuoteDto, @CurrentUser() me: AdminMe): Promise<OrderQuoteResult> {
    return this.orders.quote(body, me);
  }

  /** Tạo đơn chờ thanh toán cho khách có sẵn, có mã chuyển khoản duy nhất. */
  @Post()
  create(@Body() body: OrderCreateDto, @CurrentUser() me: AdminMe): Promise<OrderItem> {
    return this.orders.create(body, me);
  }

  /** Hủy đơn chờ. Đơn không còn chờ thì 409 `ORDER_NOT_PENDING`. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<OrderItem> {
    return this.orders.cancel(id, me);
  }
}
