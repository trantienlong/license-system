import {
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  formatDuration,
  formatVnd,
  toVietnameseWords,
} from '@license-system/shared';
import type { Column, Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { vnDate } from '../../common/time/vnTime';
import type { Order } from '../../generated/prisma/client';

/** Các cột của đơn mà phiếu thu dùng. */
export type ReceiptOrder = Pick<
  Order,
  | 'status'
  | 'receiptNo'
  | 'transferCode'
  | 'planId'
  | 'durationValue'
  | 'durationUnit'
  | 'listPrice'
  | 'discountAmount'
  | 'amountDue'
  | 'amountReceived'
  | 'paymentMethod'
  | 'paidAt'
  | 'prevExpiresAt'
  | 'newExpiresAt'
  | 'voidedAt'
  | 'voidReason'
>;

/** Thông tin công ty (Setting `company`, Story 1.9). Chuỗi rỗng là chưa cấu hình. */
export interface ReceiptCompany {
  name: string;
  address: string;
  phone: string;
  zalo: string;
}

export interface ReceiptInput {
  order: ReceiptOrder;
  customer: { code: string; fullName: string };
  /** Tên gói của đơn; null khi đơn tự nhập thời hạn. */
  planName: string | null;
  /** Họ tên người xác nhận đơn (người thu); null khi không có. */
  confirmerName: string | null;
  company: ReceiptCompany;
}

/** Nội dung phiếu thu, mọi giá trị đã định dạng sẵn thành chuỗi. */
export interface ReceiptView {
  /** `name` rỗng thì không in; `lines` chỉ gồm dòng có giá trị (địa chỉ, điện thoại, Zalo). */
  company: { name: string; lines: string[] };
  receiptNo: string;
  /** `[nhãn, giá trị]` theo thứ tự in. */
  rows: [string, string][];
  /** Tên người thu in dưới chữ ký; null thì để trống. */
  collector: string | null;
  /** Dấu "ĐÃ HỦY" khi đơn đã hủy giao dịch (`VOIDED`), ngược lại null. */
  voided: { date: string; reason: string } | null;
}

/** Giá trị trống trên phiếu. */
const EMPTY = '—';
const MUTED = '#595959';
const VOID_RED = '#cf1322';
/** Cỡ chữ chung. Ca mọi trường dài tối đa vẫn vừa một trang A5; không chữ nào nhỏ hơn `SMALL`. */
const FONT_SIZE = 9;
const SMALL = 8;
const MARGIN = 20;
/** Bảng không viền, đệm dọc 1 pt mỗi phía (mặc định của `noBorders` là 2 pt). */
const ROWS_LAYOUT = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: (i: number) => (i === 0 ? 0 : 4),
  paddingRight: () => 0,
  paddingTop: () => 1,
  paddingBottom: () => 1,
};

/** Ngày lịch giờ VN dạng `DD/MM/YYYY` (đúng cả khi máy chạy `TZ=UTC`); null thành `—`. */
function displayDate(date: Date | null): string {
  if (date === null) {
    return EMPTY;
  }
  const [year, month, day] = vnDate(date).split('-');
  return `${day}/${month}/${year}`;
}

/**
 * Chuỗi người dùng nhập, gộp mọi khoảng trắng liên tiếp (kể cả xuống dòng) thành một dấu cách rồi
 * trim: pdfmake 0.2 coi mỗi `\n` trong node `text` là một lần xuống dòng bắt buộc, nên lý do nhiều
 * dòng có thể đẩy phiếu sang trang sau. U+0085 (NEL) không thuộc `\s` nhưng cũng là ngắt dòng bắt
 * buộc (UAX #14), nên gộp cùng.
 */
function oneLine(value: string): string {
  return value.replace(/[\s\u0085]+/g, ' ').trim();
}

/**
 * Nội dung phiếu thu của một đơn hoàn tất hoặc đã hủy giao dịch (FR-52). "Từ" của thời hạn áp dụng là
 * hạn trước khi xác nhận (`prevExpiresAt`) nếu nó còn sau ngày nhận tiền (`paidAt`), ngược lại là
 * ngày nhận tiền; "đến" là hạn mới (`newExpiresAt`). Thực thu là `amountReceived` (đơn hoàn tất luôn
 * có), thiếu thì lấy `amountDue`. Mọi chuỗi người dùng nhập được gộp về một dòng (`oneLine`).
 */
export function receiptView({
  order,
  customer,
  planName,
  confirmerName,
  company,
}: ReceiptInput): ReceiptView {
  const received = order.amountReceived ?? order.amountDue;
  const from =
    order.prevExpiresAt !== null &&
    (order.paidAt === null || order.prevExpiresAt.getTime() > order.paidAt.getTime())
      ? order.prevExpiresAt
      : order.paidAt;
  const address = oneLine(company.address);
  const phone = oneLine(company.phone);
  const zalo = oneLine(company.zalo);
  const lines = [
    address,
    phone === '' ? '' : `Điện thoại: ${phone}`,
    zalo === '' ? '' : `Zalo: ${zalo}`,
  ].filter((line) => line !== '');
  const collector = confirmerName === null ? null : oneLine(confirmerName);

  return {
    company: { name: oneLine(company.name), lines },
    receiptNo: order.receiptNo ?? order.transferCode,
    rows: [
      ['Khách hàng', `${oneLine(customer.fullName)} (${oneLine(customer.code)})`],
      [
        'Gói',
        planName === null
          ? formatDuration(order.durationValue, order.durationUnit)
          : oneLine(planName),
      ],
      ['Thời hạn áp dụng', `Từ ${displayDate(from)} đến ${displayDate(order.newExpiresAt)}`],
      ['Giá', formatVnd(order.listPrice)],
      ['Giảm giá', formatVnd(order.discountAmount)],
      ['Thực thu', formatVnd(received)],
      ['Bằng chữ', toVietnameseWords(received)],
      ['Phương thức', order.paymentMethod ? PAYMENT_METHOD_LABELS[order.paymentMethod] : EMPTY],
      ['Người thu', collector ?? EMPTY],
      ['Ngày thu', displayDate(order.paidAt)],
    ],
    collector,
    voided:
      order.status === OrderStatus.VOIDED
        ? {
            date: displayDate(order.voidedAt),
            reason: order.voidReason === null ? EMPTY : oneLine(order.voidReason),
          }
        : null,
  };
}

/** Một cột của khối ký: vai trò, dòng hướng dẫn, chỗ ký và họ tên (nếu có). */
function signature(role: string, name: string | null): Column {
  return {
    width: '*',
    alignment: 'center',
    stack: [
      { text: role, bold: true },
      { text: '(Ký, ghi rõ họ tên)', fontSize: SMALL, color: MUTED },
      { text: name ?? ' ', margin: [0, 20, 0, 0] },
    ],
  };
}

/**
 * Định nghĩa pdfmake của phiếu thu: một trang A5 dọc, font Roboto nhúng. Chuỗi người dùng nhập chỉ
 * nằm trong node `text` (pdfmake 0.2 đọc file local khi gặp đường dẫn ở `image`). Logo chỉ nhận data
 * URL dựng từ byte ảnh đã kiểm tra; null thì không có logo.
 */
export function receiptDocument(
  view: ReceiptView,
  logoDataUrl: string | null,
): TDocumentDefinitions {
  const companyBlock: Content[] = [
    ...(view.company.name === ''
      ? []
      : [{ text: view.company.name, bold: true, fontSize: FONT_SIZE }]),
    ...view.company.lines.map((line): Content => ({ text: line, fontSize: SMALL, color: MUTED })),
  ];
  const header: Column[] = [];
  if (logoDataUrl !== null) {
    header.push({ width: 56, image: 'logo', fit: [56, 56] });
  }
  if (companyBlock.length > 0) {
    header.push({ width: '*', stack: companyBlock });
  }

  const content: Content[] = [
    ...(header.length === 0 ? [] : [{ columns: header, columnGap: 10 }]),
    {
      text: 'PHIẾU THU',
      bold: true,
      fontSize: 14,
      alignment: 'center',
      margin: [0, header.length === 0 ? 0 : 8, 0, 1],
    },
    { text: `Số: ${view.receiptNo}`, alignment: 'center', color: MUTED },
    ...(view.voided === null
      ? []
      : [
          {
            text: [
              { text: `ĐÃ HỦY ngày ${view.voided.date}. `, bold: true },
              { text: `Lý do: ${view.voided.reason}` },
            ],
            color: VOID_RED,
            fontSize: SMALL,
            alignment: 'center',
            margin: [0, 4, 0, 0],
          } satisfies Content,
        ]),
    {
      table: {
        widths: [76, '*'],
        body: view.rows.map(([label, value]) => [{ text: label, color: MUTED }, { text: value }]),
      },
      layout: ROWS_LAYOUT,
      margin: [0, 8, 0, 0],
    },
    {
      columns: [signature('Người nộp tiền', null), signature('Người thu tiền', view.collector)],
      columnGap: 10,
      margin: [0, 10, 0, 0],
    },
  ];

  return {
    pageSize: 'A5',
    pageOrientation: 'portrait',
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    defaultStyle: { font: 'Roboto', fontSize: FONT_SIZE },
    info: { title: `Phiếu thu ${view.receiptNo}` },
    ...(logoDataUrl === null ? {} : { images: { logo: logoDataUrl } }),
    ...(view.voided === null
      ? {}
      : { watermark: { text: 'ĐÃ HỦY', color: VOID_RED, opacity: 0.2, bold: true } }),
    content,
  };
}
