import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type OrderPaymentInfo, OrderStatus } from '@license-system/shared';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import type { Order } from '../../generated/prisma/client';
import type { BankSettings } from '../settings/defaults';
import { SettingsService } from '../settings/settings.service';
import { VietQrService } from '../vietqr/vietqr.service';

/** Đơn chờ trong phạm vi và ngân hàng nhận tiền đã cấu hình. */
interface PendingPayment {
  order: Order;
  bank: BankSettings;
}

/**
 * Thông tin chuyển khoản và ảnh VietQR của một đơn chờ (Story 2.8, FR-42, architecture 6.5).
 * Chỉ đọc: không ghi DB, không ghi nhật ký, không gọi dịch vụ ngoài (ADR-11). Tách khỏi
 * `OrdersService` để không đổi constructor và spec của nó.
 */
@Injectable()
export class OrderPaymentService {
  constructor(
    private readonly scope: CustomerScopeService,
    private readonly settings: SettingsService,
    private readonly vietQr: VietQrService,
  ) {}

  /** `GET /orders/:id/payment-info`: ngân hàng nhận, số tiền phải trả, mã chuyển khoản của đơn. */
  async paymentInfo(rawId: string, user: ScopeUser): Promise<OrderPaymentInfo> {
    const { order, bank } = await this.pending(rawId, user);
    return {
      orderId: order.id,
      transferCode: order.transferCode,
      amountDue: order.amountDue,
      bank: { bankName: bank.bankName, accountNo: bank.accountNo, accountName: bank.accountName },
    };
  }

  /** `GET /orders/:id/qr.png`: ảnh VietQR của số phải trả, nội dung là mã chuyển khoản. */
  async qrPng(rawId: string, user: ScopeUser): Promise<Buffer> {
    const { order, bank } = await this.pending(rawId, user);
    const payload = this.vietQr.buildPayload({
      bin: bank.bin,
      accountNo: bank.accountNo,
      amount: order.amountDue,
      content: order.transferCode,
    });
    return this.vietQr.renderPng(payload);
  }

  /**
   * Thứ tự lỗi: đơn ngoài phạm vi, đã xóa (khách), không tồn tại, id sai dạng → 404 `NOT_FOUND`;
   * đơn không còn chờ → 409 `ORDER_NOT_PENDING`; chưa lưu BIN hoặc số tài khoản → 409
   * `BANK_NOT_CONFIGURED`.
   */
  private async pending(rawId: string, user: ScopeUser): Promise<PendingPayment> {
    const order = await this.scope.findOrderOrThrow(user, rawId);
    if (order.status !== OrderStatus.PENDING) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.ORDER_NOT_PENDING);
    }
    const bank = await this.settings.get('bank');
    if (bank.bin === '' || bank.accountNo === '') {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.BANK_NOT_CONFIGURED);
    }
    return { order, bank };
  }
}
