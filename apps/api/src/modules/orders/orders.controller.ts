import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  type AdminMe,
  type OrderItem,
  type OrderPaymentInfo,
  type OrderQuoteResult,
} from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { OrderCreateDto, OrderQuoteDto } from './dto/order.dto';
import { OrderPaymentService } from './order-payment.service';
import { OrdersService } from './orders.service';

/**
 * Đơn hàng (`/api/admin/orders`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Không có `@Roles`: mọi người đã đăng nhập đều gọi được. Khách hoặc đơn
 * ngoài phạm vi, đã xóa, không tồn tại hoặc id sai dạng: 404 `NOT_FOUND`.
 */
@Controller('admin/orders')
@UseGuards(JwtAdminGuard, RolesGuard)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payment: OrderPaymentService,
  ) {}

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

  /**
   * Thông tin chuyển khoản của đơn chờ cho Modal QR (ngân hàng nhận, số tiền, mã chuyển khoản).
   * Đơn không còn chờ: 409 `ORDER_NOT_PENDING`; chưa cấu hình ngân hàng: 409 `BANK_NOT_CONFIGURED`.
   */
  @Get(':id/payment-info')
  paymentInfo(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<OrderPaymentInfo> {
    return this.payment.paymentInfo(id, me);
  }

  /** Ảnh VietQR (PNG) của đơn chờ, không cache. Lỗi như `payment-info`. */
  @Get(':id/qr.png')
  async qrPng(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const png = await this.payment.qrPng(id, me);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(png, { type: 'image/png', length: png.length });
  }

  /** Hủy đơn chờ. Đơn không còn chờ thì 409 `ORDER_NOT_PENDING`. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<OrderItem> {
    return this.orders.cancel(id, me);
  }
}
