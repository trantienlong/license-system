import { join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import PdfPrinter from 'pdfmake';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';

/**
 * Thư mục font của phiếu thu: `apps/api/assets/fonts` (Roboto 3.016, giấy phép OFL 1.1 trong
 * `OFL.txt`). `src/modules/receipts` (ts-jest) và `dist/modules/receipts` (bản build, `rootDir: src`)
 * đều cách `apps/api` ba cấp, nên cùng một đường dẫn tương đối dùng được cho cả hai.
 */
export const RECEIPT_FONT_DIR = resolve(__dirname, '../../../assets/fonts');

const REGULAR = join(RECEIPT_FONT_DIR, 'Roboto-Regular.ttf');
const MEDIUM = join(RECEIPT_FONT_DIR, 'Roboto-Medium.ttf');

/**
 * Dựng file PDF từ định nghĩa pdfmake 0.2 (architecture 6.6). Một `PdfPrinter` với font `Roboto`
 * nhúng: thường và nghiêng dùng Regular, đậm và đậm nghiêng dùng Medium (không có file nghiêng).
 * Không dùng font chuẩn của PDF, vì chúng không có chữ tiếng Việt có dấu.
 */
@Injectable()
export class ReceiptPdfRenderer {
  private readonly printer = new PdfPrinter({
    Roboto: { normal: REGULAR, bold: MEDIUM, italics: REGULAR, bolditalics: MEDIUM },
  });

  /**
   * Gom stream pdfkit thành Buffer. Lỗi khi dựng (ví dụ ảnh hỏng: pdfmake ném chuỗi, không phải
   * `Error`) hoặc khi ghi stream thì reject bằng một `Error`.
   */
  render(doc: TDocumentDefinitions): Promise<Buffer> {
    return new Promise<Buffer>((resolvePdf, reject) => {
      const fail = (err: unknown) => reject(err instanceof Error ? err : new Error(String(err)));
      let pdf: PDFKit.PDFDocument;
      try {
        pdf = this.printer.createPdfKitDocument(doc);
      } catch (err) {
        fail(err);
        return;
      }
      const chunks: Buffer[] = [];
      pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
      pdf.on('end', () => resolvePdf(Buffer.concat(chunks)));
      pdf.on('error', fail);
      pdf.end();
    });
  }
}
