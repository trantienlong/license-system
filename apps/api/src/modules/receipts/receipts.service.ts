import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ErrorCode, OrderStatus } from '@license-system/shared';
import { PNG } from 'pngjs';
import { AppException } from '../../common/errors/app.exception';
import { CustomerScopeService, type ScopeUser } from '../../common/scope/customer-scope.service';
import { PrismaService } from '../../prisma/prisma.service';
import { detectImageType } from '../files/image-type';
import { SettingsService } from '../settings/settings.service';
import { type ReceiptView, receiptDocument, receiptView } from './receipt-document';
import { ReceiptPdfRenderer } from './receipt-pdf';

/** Phiếu thu đã dựng: tên file gợi ý (`PT-….pdf`) và nội dung PDF. */
export interface ReceiptPdf {
  fileName: string;
  pdf: Buffer;
}

/**
 * Phiếu thu PDF của đơn (Story 2.13, FR-52, architecture 6.6). Chỉ đọc: không ghi DB, không ghi
 * nhật ký, không đổi `receiptNo`.
 */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly settings: SettingsService,
    private readonly renderer: ReceiptPdfRenderer,
  ) {}

  /**
   * `GET /orders/:id/receipt.pdf`. Thứ tự lỗi: id sai dạng, đơn ngoài phạm vi, không tồn tại hoặc
   * khách đã xóa → 404 `NOT_FOUND`; đơn không `COMPLETED` / `VOIDED` → 409 `ORDER_NOT_COMPLETED`.
   * Đơn `VOIDED` in kèm dấu "ĐÃ HỦY", giữ số phiếu cũ.
   */
  async receiptPdf(rawId: string, user: ScopeUser): Promise<ReceiptPdf> {
    const order = await this.scope.findOrderOrThrow(user, rawId);
    if (order.status !== OrderStatus.COMPLETED && order.status !== OrderStatus.VOIDED) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.ORDER_NOT_COMPLETED);
    }
    const [customer, plan, confirmer, company] = await Promise.all([
      this.prisma.customer.findFirst({
        where: this.scope.customerWhere(user, { id: order.customerId }),
        select: { code: true, fullName: true },
      }),
      order.planId
        ? this.prisma.plan.findUnique({ where: { id: order.planId }, select: { name: true } })
        : null,
      order.confirmedById
        ? this.prisma.adminUser.findUnique({
            where: { id: order.confirmedById },
            select: { fullName: true },
          })
        : null,
      this.settings.get('company'),
    ]);
    if (!customer) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    }
    const logo = company.logoKey ? await this.logoDataUrl() : null;
    const view = receiptView({
      order,
      customer,
      planName: plan?.name ?? null,
      confirmerName: confirmer?.fullName ?? null,
      company,
    });
    const receiptNo = order.receiptNo ?? order.transferCode;
    return { fileName: `${receiptNo}.pdf`, pdf: await this.render(view, logo) };
  }

  /**
   * Logo đúng magic bytes nhưng hỏng (pdfkit không đọc được) thì ghi cảnh báo và in lại không có
   * logo, để một file logo lỗi không làm hỏng mọi phiếu thu. Lỗi khi không có logo thì ném tiếp.
   */
  private async render(view: ReceiptView, logo: string | null): Promise<Buffer> {
    if (logo !== null) {
      try {
        return await this.renderer.render(receiptDocument(view, logo));
      } catch (err) {
        this.logger.warn(`Không đọc được logo công ty, in phiếu thu không có logo: ${String(err)}`);
      }
    }
    return this.renderer.render(receiptDocument(view, null));
  }

  /**
   * Logo công ty dạng data URL. Chỉ nhận byte PNG / JPEG thật (`detectImageType`); file đã mất, khóa
   * lạ (404 của `readCompanyLogo`) hoặc byte loại khác thì in phiếu không có logo. PNG phải giải mã
   * trọn vẹn được (`PNG.sync.read`): pdfkit giải nén dữ liệu ảnh PNG bất đồng bộ và ném lỗi trong
   * callback của zlib, lỗi đó không bắt được và làm sập cả tiến trình API.
   */
  private async logoDataUrl(): Promise<string | null> {
    let data: Buffer;
    try {
      ({ data } = await this.settings.readCompanyLogo());
    } catch (err) {
      if (err instanceof AppException) {
        return null;
      }
      throw err;
    }
    const type = detectImageType(data);
    if (type !== 'image/png' && type !== 'image/jpeg') {
      return null;
    }
    if (type === 'image/png' && !decodesAsPng(data)) {
      return null;
    }
    return `data:${type};base64,${data.toString('base64')}`;
  }
}

/** PNG giải mã đồng bộ được trọn vẹn (cấu trúc chunk, CRC, dữ liệu nén, bộ lọc dòng). */
function decodesAsPng(data: Buffer): boolean {
  try {
    PNG.sync.read(data);
    return true;
  } catch {
    return false;
  }
}
