import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AdminRole,
  type AdminMe,
  type OrderConfirmPreview,
  type OrderItem,
  type OrderListItem,
  type OrderPaymentInfo,
  type OrderQuoteResult,
  type Paginated,
  RECEIPT_IMAGE_MAX_BYTES,
} from '@license-system/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { uploadLimits } from '../../common/validation/multipart';
import type { MemoryFile } from '../files/uploaded-file';
import { ReceiptsService } from '../receipts/receipts.service';
import {
  OrderConfirmDto,
  OrderCreateDto,
  OrderCreateQueryDto,
  OrderListQueryDto,
  OrderQuoteDto,
  OrderVoidDto,
} from './dto/order.dto';
import { OrderListService } from './order-list.service';
import { OrderPaymentService } from './order-payment.service';
import { OrdersService } from './orders.service';

/**
 * Ảnh biên lai (multipart, field file `receiptImage`, bộ nhớ): tối đa `RECEIPT_IMAGE_MAX_BYTES`
 * (lớn hơn thì 413), một file. Request JSON đi qua interceptor mà không đổi gì.
 */
const ReceiptImageInterceptor = FileInterceptor('receiptImage', {
  limits: uploadLimits(RECEIPT_IMAGE_MAX_BYTES),
});

/**
 * Đơn hàng (`/api/admin/orders`, architecture 7.1): ADMIN và STAFF, dữ liệu theo phạm vi
 * (`CustomerScopeService`). Class không có `@Roles`: mọi người đã đăng nhập đều gọi được, trừ hủy
 * giao dịch (`@Roles(ADMIN)`, STAFF nhận 403). Khách hoặc đơn ngoài phạm vi, đã xóa, không tồn tại
 * hoặc id sai dạng: 404 `NOT_FOUND`.
 */
@Controller('admin/orders')
@UseGuards(JwtAdminGuard, RolesGuard)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly orderList: OrderListService,
    private readonly payment: OrderPaymentService,
    private readonly receipts: ReceiptsService,
  ) {}

  /**
   * Danh sách đơn trong phạm vi (Story 2.12, FR-53), mới nhất trước, có phân trang. Lọc theo
   * `status`, `planId`, `createdById` (bỏ qua với STAFF), khoảng ngày VN `from`–`to` theo `dateField`
   * (`createdAt` mặc định hoặc `paidAt`). STAFF không nhận `creditedToId`, `commissionRate` của đơn
   * tính doanh số cho người khác. Chỉ đọc. `format=xlsx` (Story 6.1): file `don-hang` cùng bộ lọc và
   * phạm vi, bỏ qua phân trang.
   */
  @Get()
  list(
    @Query() query: OrderListQueryDto,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Paginated<OrderListItem> | void> {
    return query.format === 'xlsx'
      ? this.orderList.exportList(query, me, res)
      : this.orderList.list(query, me);
  }

  /** Báo giá: không ghi gì. Mã giảm giá không dùng được thì 422 `DISCOUNT_INVALID`. */
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  quote(@Body() body: OrderQuoteDto, @CurrentUser() me: AdminMe): Promise<OrderQuoteResult> {
    return this.orders.quote(body, me);
  }

  /**
   * Tạo đơn chờ thanh toán cho khách có sẵn, có mã chuyển khoản duy nhất. `?confirm=true` (Gia hạn
   * nhanh): tạo và xác nhận đã thu trong một transaction, body có `payment`, ảnh biên lai tùy chọn
   * (multipart `receiptImage`); trả đơn đã hoàn tất.
   */
  @Post()
  @UseInterceptors(ReceiptImageInterceptor)
  create(
    @Body() body: OrderCreateDto,
    @Query() query: OrderCreateQueryDto,
    @UploadedFile() file: MemoryFile | undefined,
    @CurrentUser() me: AdminMe,
  ): Promise<OrderItem> {
    return this.orders.create(body, me, { confirm: query.confirm, receiptImage: file });
  }

  /**
   * Tóm tắt của đơn chờ cho hộp xác nhận đã thu (hạn trước → sau nếu xác nhận ngay). Chỉ đọc. Đơn
   * không còn chờ: 409 `ORDER_NOT_PENDING`.
   */
  @Get(':id/confirm-preview')
  confirmPreview(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
  ): Promise<OrderConfirmPreview> {
    return this.orders.confirmPreview(id, me);
  }

  /**
   * Xác nhận đã thu (JSON hoặc multipart: `amountReceived`, `paidAt?`, `paymentMethod`, ảnh
   * `receiptImage?`): đơn hoàn tất, khách được kích hoạt / gia hạn. Đơn không còn chờ: 409
   * `ORDER_NOT_PENDING`; thiếu ảnh khi Cấu hình bắt buộc: 422 `RECEIPT_REQUIRED`; mã giảm giá hết
   * lượt: 422 `DISCOUNT_EXHAUSTED`.
   */
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(ReceiptImageInterceptor)
  confirm(
    @Param('id') id: string,
    @Body() body: OrderConfirmDto,
    @UploadedFile() file: MemoryFile | undefined,
    @CurrentUser() me: AdminMe,
  ): Promise<OrderItem> {
    return this.orders.confirm(id, body, file, me);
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

  /**
   * Phiếu thu PDF (A5, xem trực tiếp), không cache. Đơn `COMPLETED` in bình thường, đơn `VOIDED` in
   * kèm dấu "ĐÃ HỦY"; đơn khác: 409 `ORDER_NOT_COMPLETED`. Tên file là số phiếu thu (`PT-….pdf`).
   */
  @Get(':id/receipt.pdf')
  async receiptPdf(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { fileName, pdf } = await this.receipts.receiptPdf(id, me);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      length: pdf.length,
      disposition: `inline; filename="${fileName}"`,
    });
  }

  /**
   * Ảnh biên lai của đơn (Story 2.12): đúng byte đã lưu, `Content-Type` theo magic bytes, không cache
   * (dữ liệu khách). Đơn không có ảnh hoặc file đã mất: 404 như đơn không tồn tại. Chỉ đọc.
   */
  @Get(':id/receipt-image')
  async receiptImage(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { data, contentType } = await this.orderList.receiptImage(id, me);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(data, { type: contentType, length: data.length });
  }

  /** Một đơn trong phạm vi (Story 2.12), cùng dạng dòng của danh sách. Chỉ đọc. */
  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<OrderListItem> {
    return this.orderList.get(id, me);
  }

  /** Hủy đơn chờ. Đơn không còn chờ thì 409 `ORDER_NOT_PENDING`. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<OrderItem> {
    return this.orders.cancel(id, me);
  }

  /**
   * Hủy giao dịch (void) đơn hoàn tất mới nhất của khách (Story 2.11, FR-48): khách về đúng trạng thái
   * trước khi xác nhận đơn, đơn thành `VOIDED` (giữ số phiếu thu). Đơn không hoàn tất hoặc không phải
   * đơn hoàn tất mới nhất: 409 `VOID_NOT_LATEST`.
   */
  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @Roles(AdminRole.ADMIN)
  voidOrder(
    @Param('id') id: string,
    @Body() body: OrderVoidDto,
    @CurrentUser() me: AdminMe,
  ): Promise<OrderItem> {
    return this.orders.void(id, body, me);
  }
}
