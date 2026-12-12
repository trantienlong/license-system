import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  UNKNOWN_BANK_MESSAGE,
  VIETQR_PREVIEW_AMOUNT,
  VIETQR_PREVIEW_CONTENT,
  type VietQrPreviewQueryInput,
} from '@license-system/shared';
import { toBuffer } from 'qrcode';
import { AppException } from '../../common/errors/app.exception';
import { findBank } from './banks';

/** Thông tin để sinh một mã VietQR chuyển khoản tới tài khoản. */
export interface VietQrInput {
  /** Mã BIN NAPAS của ngân hàng nhận, 6 chữ số. */
  bin: string;
  /** Số tài khoản nhận. */
  accountNo: string;
  /** Số tiền VND, số nguyên ≥ 0. */
  amount: number;
  /** Nội dung chuyển khoản (mã chuyển khoản của đơn). */
  content: string;
}

/** Kích thước ảnh PNG (px) và lề (ô module) theo architecture 6.5. */
export const VIETQR_PNG_WIDTH = 560;
export const VIETQR_PNG_MARGIN = 2;

/** GUID của NAPAS trong trường `38`. */
const NAPAS_GUID = 'A000000727';
/** Dịch vụ "chuyển nhanh NAPAS 247 tới tài khoản". */
const SERVICE_TO_ACCOUNT = 'QRIBFTTA';
/** Mã tiền tệ VND (ISO 4217). */
const CURRENCY_VND = '704';
const COUNTRY_VN = 'VN';
/** ID và độ dài của trường CRC, nằm trong phần được tính CRC. */
const CRC_TAG = '6304';

/**
 * CRC-16/CCITT-FALSE: poly `0x1021`, init `0xFFFF`, không đảo bit, không XOR cuối; tính trên byte
 * UTF-8 của `text`. Trả 4 ký tự hex HOA (ví dụ `'123456789'` → `'29B1'`).
 */
export function crc16CcittFalse(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'utf8')) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Một trường EMVCo: ID(2) + LEN(2) + VALUE. Giá trị rỗng hoặc quá 99 ký tự là lỗi lập trình. */
function tlv(id: string, value: string): string {
  if (value.length === 0 || value.length > 99) {
    throw new Error(`VietQR: trường ${id} dài ${value.length} ký tự, phải từ 1 đến 99.`);
  }
  return id + String(value.length).padStart(2, '0') + value;
}

/**
 * Sinh mã VietQR (EMVCo, NAPAS 247) ở backend, không gọi dịch vụ ngoài (ADR-11, architecture 6.5).
 * Story 2.8 dùng cho QR của đơn và QR mẫu ở trang Cấu hình; Story 3.6 dùng lại cho QR gia hạn.
 */
@Injectable()
export class VietQrService {
  /**
   * Chuỗi EMVCo theo thứ tự `00 01 38 53 54 58 62 63`, `63` là CRC của toàn chuỗi trước nó kèm
   * `6304`. `amount` không phải số nguyên ≥ 0, hay một trường rỗng / quá 99 ký tự thì ném lỗi.
   */
  buildPayload({ bin, accountNo, amount, content }: VietQrInput): string {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error(`VietQR: số tiền ${amount} phải là số nguyên ≥ 0.`);
    }
    const beneficiary =
      tlv('00', NAPAS_GUID) +
      tlv('01', tlv('00', bin) + tlv('01', accountNo)) +
      tlv('02', SERVICE_TO_ACCOUNT);
    const body =
      tlv('00', '01') +
      tlv('01', '12') +
      tlv('38', beneficiary) +
      tlv('53', CURRENCY_VND) +
      tlv('54', String(amount)) +
      tlv('58', COUNTRY_VN) +
      tlv('62', tlv('08', content)) +
      CRC_TAG;
    return body + crc16CcittFalse(body);
  }

  /** Ảnh PNG 560×560 của `payload` (`qrcode`, lề 2 ô). */
  renderPng(payload: string): Promise<Buffer> {
    return toBuffer(payload, { width: VIETQR_PNG_WIDTH, margin: VIETQR_PNG_MARGIN });
  }

  /**
   * QR mẫu của trang Cấu hình (`GET /vietqr/preview.png`): `VIETQR_PREVIEW_AMOUNT` ₫, nội dung
   * `VIETQR_PREVIEW_CONTENT`, tới `bin` + `accountNo` đang nhập (chưa lưu). BIN không có trong danh
   * sách ngân hàng thì 400 ở `bin`, như `PUT /settings/bank`.
   */
  async previewPng({ bin, accountNo }: VietQrPreviewQueryInput): Promise<Buffer> {
    if (!findBank(bin)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, {
        fields: [{ field: 'bin', message: UNKNOWN_BANK_MESSAGE }],
      });
    }
    return this.renderPng(
      this.buildPayload({
        bin,
        accountNo,
        amount: VIETQR_PREVIEW_AMOUNT,
        content: VIETQR_PREVIEW_CONTENT,
      }),
    );
  }
}
