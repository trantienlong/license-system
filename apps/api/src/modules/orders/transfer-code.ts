import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/**
 * Bảng chữ của phần ngẫu nhiên trong mã chuyển khoản (FR-41, architecture 6.4): chữ hoa và số, bỏ
 * các ký tự dễ nhầm khi khách gõ nội dung chuyển khoản: `0`, `O`, `1`, `I`, `L`. 31 ký tự.
 */
export const TRANSFER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Số ký tự ngẫu nhiên sau tiền tố (`license.transferCodePrefix`): `LIC` + 6 = `LIC7K2Q9M`. */
export const TRANSFER_CODE_LENGTH = 6;

/**
 * Sinh phần ngẫu nhiên của mã chuyển khoản bằng `crypto.randomInt` (không dùng `Math.random`).
 * Là provider để e2e ép lần sinh đầu trùng một mã đã có (`jest.spyOn(..., 'suffix')`).
 */
@Injectable()
export class TransferCodeGenerator {
  suffix(): string {
    let result = '';
    for (let i = 0; i < TRANSFER_CODE_LENGTH; i += 1) {
      result += TRANSFER_CODE_ALPHABET[randomInt(TRANSFER_CODE_ALPHABET.length)];
    }
    return result;
  }
}
