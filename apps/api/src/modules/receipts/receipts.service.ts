import { inflateSync } from 'node:zlib';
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

/**
 * Số điểm ảnh tối đa của logo PNG được giải mã (2048 × 2048). Logo in trong khung 56 pt (khoảng 233 px
 * ở 300 dpi) nên thế là dư; giới hạn chặn file nhỏ mà kích thước ảnh lớn (PNG 1 bit 8000 × 8000 chỉ
 * khoảng 8 KB) bắt mỗi phiếu thu cấp hàng trăm MB và chặn event loop nhiều giây.
 */
const LOGO_MAX_PIXELS = 2048 * 2048;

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
   * lạ (404 của `readCompanyLogo`) hoặc byte loại khác thì in phiếu không có logo. PNG được viết lại
   * bằng `normalizedPng`; không viết lại được thì cũng in không có logo.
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
    if (type === 'image/jpeg') {
      return `data:${type};base64,${data.toString('base64')}`;
    }
    if (type !== 'image/png') {
      return null;
    }
    const png = normalizedPng(data);
    if (png === null) {
      this.logger.warn('Logo PNG hỏng hoặc quá lớn, in phiếu thu không có logo');
      return null;
    }
    return `data:image/png;base64,${png.toString('base64')}`;
  }
}

/**
 * Logo PNG viết lại thành RGB 8 bit, không interlace, kênh alpha trộn lên nền trắng. pdfkit nhúng thẳng
 * loại PNG này mà không giải nén. Với PNG có alpha, có tRNS bảng màu hoặc interlace, pdfkit giải nén
 * bất đồng bộ qua png-js và ném lỗi trong callback của zlib (luồng zlib cụt hay hỏng, interlace rộng
 * ≤ 4 px), lỗi đó không bắt được và làm sập cả tiến trình API. Trả null khi ảnh quá `LOGO_MAX_PIXELS`
 * (đọc ở IHDR, trước khi giải mã), khi luồng zlib của IDAT hỏng hoặc cụt (`inflateSync` của Node:
 * `pngjs` 7 trên Node 24 bỏ qua lỗi zlib và trả byte chưa khởi tạo), hoặc khi `pngjs` không giải mã được.
 */
function normalizedPng(data: Buffer): Buffer | null {
  try {
    const pixels = data.readUInt32BE(16) * data.readUInt32BE(20);
    if (pixels === 0 || pixels > LOGO_MAX_PIXELS) {
      return null;
    }
    // Mỗi dòng đã lưu có ít nhất một điểm ảnh: dữ liệu giải nén ≤ 8 byte mỗi điểm ảnh + 1 byte lọc mỗi dòng.
    inflateSync(idatStream(data), { maxOutputLength: pixels * 9 });
    return PNG.sync.write(PNG.sync.read(data), { colorType: 2 });
  } catch {
    return null;
  }
}

/** Dữ liệu nén của mọi chunk IDAT ghép lại; chunk bị cụt thì ném lỗi. */
function idatStream(data: Buffer): Buffer {
  const parts: Buffer[] = [];
  let offset = 8;
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > data.length) {
      throw new Error('Truncated PNG chunk');
    }
    if (data.toString('latin1', offset + 4, offset + 8) === 'IDAT') {
      parts.push(data.subarray(offset + 8, offset + 8 + length));
    }
    offset = end;
  }
  return Buffer.concat(parts);
}
