import { ErrorCode, UNKNOWN_BANK_MESSAGE } from '@license-system/shared';
import { decodeQrPng } from '../../../test/support/qr-image';
import { AppException } from '../../common/errors/app.exception';
import { VietQrService, crc16CcittFalse } from './vietqr.service';

/**
 * Chuỗi đối chiếu, đặt nguyên văn (TCCN 1):
 * - `REF_LIB`: ví dụ ACB (BIN 970416) trong README của thư viện `vietnam-qr-pay` 1.6.0
 *   (github.com/xuannghia/vietnam-qr-pay).
 * - `REF_TCCN1`: ghép TLV theo bảng architecture 6.5, CRC bằng `binascii.crc_hqx(body, 0xFFFF)` của
 *   Python stdlib; cùng cách ghép đó tái tạo đúng `REF_LIB`.
 */
const REF_LIB =
  '00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA53037045405100005802VN62150811Chuyen tien630453E6';
const REF_TCCN1 =
  '00020101021238540010A00000072701240006970436011001234567890208QRIBFTTA530370454064500005802VN62130809LIC7K2Q9M63043509';

/**
 * Thời gian chờ của test vẽ ảnh: trong sandbox vm của Jest, bước lọc dòng PNG của `pngjs` chậm
 * khoảng 100 lần so với Node thường (~1,5 s thay vì ~15 ms); khi `pnpm test` chạy song song cả ba gói
 * đã đo được ~11 s. Chạy thật trong Nest không bị.
 */
const RENDER_TIMEOUT_MS = 30_000;

const TCCN1_INPUT = {
  bin: '970436',
  accountNo: '0123456789',
  amount: 450_000,
  content: 'LIC7K2Q9M',
};

interface Field {
  id: string;
  value: string;
}

/** Tách chuỗi TLV (ID 2 + LEN 2 + VALUE) thành các trường theo thứ tự; sai dạng thì ném lỗi. */
function parseTlv(text: string): Field[] {
  const fields: Field[] = [];
  let at = 0;
  while (at < text.length) {
    const id = text.slice(at, at + 2);
    const lengthText = text.slice(at + 2, at + 4);
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(lengthText)) {
      throw new Error(`TLV sai dạng ở vị trí ${at}: ${text.slice(at)}`);
    }
    const length = Number(lengthText);
    const value = text.slice(at + 4, at + 4 + length);
    if (value.length !== length) {
      throw new Error(`TLV ${id} thiếu ký tự: cần ${length}, có ${value.length}`);
    }
    fields.push({ id, value });
    at += 4 + length;
  }
  return fields;
}

function valueOf(fields: Field[], id: string): string {
  const found = fields.find((field) => field.id === id);
  if (!found) {
    throw new Error(`Không có trường ${id}`);
  }
  return found.value;
}

describe('crc16CcittFalse', () => {
  it('gives 29B1 for the check vector 123456789 (TCCN 2)', () => {
    expect(crc16CcittFalse('123456789')).toBe('29B1');
  });

  it('gives the init value FFFF for an empty string', () => {
    expect(crc16CcittFalse('')).toBe('FFFF');
  });

  it('pads to 4 uppercase hex characters', () => {
    for (const text of ['A', 'abc', '0002010102', REF_LIB.slice(0, -4)]) {
      expect(crc16CcittFalse(text)).toMatch(/^[0-9A-F]{4}$/);
    }
  });
});

describe('VietQrService', () => {
  const service = new VietQrService();

  describe('buildPayload', () => {
    it('builds the reference string of TCCN 1', () => {
      expect(service.buildPayload(TCCN1_INPUT)).toBe(REF_TCCN1);
    });

    it('matches the string of an existing VietQR library for the same inputs', () => {
      expect(
        service.buildPayload({
          bin: '970416',
          accountNo: '257678859',
          amount: 10_000,
          content: 'Chuyen tien',
        }),
      ).toBe(REF_LIB);
    });

    it('has the fields 00 01 38 53 54 58 62 63 in order, with their values (TCCN 1)', () => {
      const fields = parseTlv(service.buildPayload(TCCN1_INPUT));

      expect(fields.map((field) => field.id)).toEqual([
        '00',
        '01',
        '38',
        '53',
        '54',
        '58',
        '62',
        '63',
      ]);
      expect(valueOf(fields, '00')).toBe('01');
      expect(valueOf(fields, '01')).toBe('12');
      expect(valueOf(fields, '53')).toBe('704');
      expect(valueOf(fields, '54')).toBe('450000');
      expect(valueOf(fields, '58')).toBe('VN');
      expect(parseTlv(valueOf(fields, '62'))).toEqual([{ id: '08', value: 'LIC7K2Q9M' }]);
    });

    it('nests the NAPAS GUID, the BIN and account number, then QRIBFTTA in field 38', () => {
      const beneficiary = parseTlv(valueOf(parseTlv(service.buildPayload(TCCN1_INPUT)), '38'));

      expect(beneficiary.map((field) => field.id)).toEqual(['00', '01', '02']);
      expect(valueOf(beneficiary, '00')).toBe('A000000727');
      expect(parseTlv(valueOf(beneficiary, '01'))).toEqual([
        { id: '00', value: '970436' },
        { id: '01', value: '0123456789' },
      ]);
      expect(valueOf(beneficiary, '02')).toBe('QRIBFTTA');
    });

    it('ends with 6304 and the CRC of everything before the CRC value, 6304 included (TCCN 2)', () => {
      const payload = service.buildPayload(TCCN1_INPUT);

      expect(payload.slice(-8, -4)).toBe('6304');
      expect(payload.slice(-4)).toBe(crc16CcittFalse(payload.slice(0, -4)));
      expect(payload.slice(-4)).not.toBe(crc16CcittFalse(payload.slice(0, -8)));
    });

    it('writes an amount of 0 as 54 = 0', () => {
      const fields = parseTlv(service.buildPayload({ ...TCCN1_INPUT, amount: 0 }));

      expect(valueOf(fields, '54')).toBe('0');
    });

    it('accepts a value of exactly 99 characters', () => {
      const content = 'A'.repeat(95);
      const fields = parseTlv(service.buildPayload({ ...TCCN1_INPUT, content }));

      expect(valueOf(fields, '62')).toBe(`0895${content}`);
    });

    it.each([
      ['a content over 99 characters', { content: 'A'.repeat(100) }],
      ['a field 62 over 99 characters', { content: 'A'.repeat(96) }],
      ['an empty content', { content: '' }],
      ['an empty account number', { accountNo: '' }],
      ['an empty BIN', { bin: '' }],
      ['an amount with decimals', { amount: 1.5 }],
      ['a negative amount', { amount: -1 }],
      ['a NaN amount', { amount: Number.NaN }],
      ['an infinite amount', { amount: Number.POSITIVE_INFINITY }],
    ])('throws for %s', (_name, override) => {
      expect(() => service.buildPayload({ ...TCCN1_INPUT, ...override })).toThrow(Error);
    });
  });

  describe('previewPng', () => {
    it('rejects a BIN outside the bank list with a field error on bin, before rendering', async () => {
      const render = jest.spyOn(service, 'renderPng');

      const err: unknown = await service
        .previewPng({ bin: '999999', accountNo: '0123456789' })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppException);
      const appErr = err as AppException;
      expect({ status: appErr.getStatus(), code: appErr.code, details: appErr.details }).toEqual({
        status: 400,
        code: ErrorCode.VALIDATION_ERROR,
        details: { fields: [{ field: 'bin', message: UNKNOWN_BANK_MESSAGE }] },
      });
      expect(render).not.toHaveBeenCalled();
      render.mockRestore();
    });
  });

  describe('renderPng', () => {
    it(
      'renders a 560×560 PNG that decodes to the payload',
      async () => {
        const payload = service.buildPayload(TCCN1_INPUT);

        const png = await service.renderPng(payload);

        expect(png.subarray(0, 8)).toEqual(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        );
        expect(decodeQrPng(png)).toEqual({ width: 560, height: 560, text: payload });
      },
      RENDER_TIMEOUT_MS,
    );
  });
});
