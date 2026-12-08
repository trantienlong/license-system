import type { Bank } from '@license-system/shared';
import banksJson from './banks.json';

/**
 * Danh sách ngân hàng VietQR (mã BIN NAPAS, tên viết tắt, tên đầy đủ) từ `banks.json`, lấy từ
 * `https://api.vietqr.io/v2/banks`. Story 2.8 dùng lại cho mã QR. Chỉ đọc.
 */
export const BANKS: readonly Readonly<Bank>[] = Object.freeze(
  banksJson.map((bank: Bank) =>
    Object.freeze({ bin: bank.bin, shortName: bank.shortName, name: bank.name }),
  ),
);

const BANKS_BY_BIN: ReadonlyMap<string, Readonly<Bank>> = new Map(
  BANKS.map((bank) => [bank.bin, bank]),
);

/** Ngân hàng có mã BIN `bin`; undefined khi không có trong danh sách. */
export function findBank(bin: string): Readonly<Bank> | undefined {
  return BANKS_BY_BIN.get(bin);
}
