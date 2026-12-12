import { ERROR_MESSAGES, ErrorCode, formatVnd } from '@license-system/shared';
import type { FormInstance, UploadFile } from 'antd';
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import dayjs from 'dayjs';
import { describe, expect, it, vi } from 'vitest';
import { applyPaymentError, confirmButtonText, paymentFromForm, termsLabel } from './payment-form';

/** Lỗi axios có body chuẩn `{ error: { code, message, details } }`. */
function apiErr(status: number, code: string, details: object = {}): AxiosError {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  return new AxiosError(
    'fail',
    AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    {
      status,
      statusText: String(status),
      headers: {},
      config,
      data: { error: { code, message: code, details } },
    },
  );
}

/** Form giả có các ô `fields` (tên ô nối bằng dấu chấm). */
function fakeForm(fields: string[]) {
  const setFields = vi.fn();
  const form = {
    getFieldsError: () =>
      fields.map((name) => ({ name: name.split('.'), errors: [], warnings: [] })),
    setFields,
  } as unknown as FormInstance;
  return { form, setFields };
}

const PAYMENT_FIELDS = [
  'payment.amountReceived',
  'payment.paidAt',
  'payment.paymentMethod',
  'receiptImage',
];

describe('paymentFromForm', () => {
  it('turns the fields into the API payment with the paidAt ISO and the chosen file', () => {
    const file = new File([new Uint8Array([1])], 'bien-lai.png', { type: 'image/png' });
    const result = paymentFromForm({
      payment: {
        amountReceived: 450_000,
        paidAt: dayjs('2027-01-08T02:30:00.000Z'),
        paymentMethod: 'CASH',
      },
      receiptImage: [{ uid: '1', name: 'bien-lai.png', originFileObj: file } as UploadFile],
    });

    expect(result).toEqual({
      payment: {
        amountReceived: 450_000,
        paymentMethod: 'CASH',
        paidAt: '2027-01-08T02:30:00.000Z',
      },
      receiptImage: file,
    });
  });

  it('leaves paidAt and the file out when empty', () => {
    expect(
      paymentFromForm({
        payment: { amountReceived: 0, paidAt: null, paymentMethod: 'BANK_TRANSFER' },
      }),
    ).toEqual({
      payment: { amountReceived: 0, paymentMethod: 'BANK_TRANSFER', paidAt: undefined },
    });
  });
});

describe('applyPaymentError', () => {
  it.each([
    [ErrorCode.RECEIPT_REQUIRED, 422, ERROR_MESSAGES.RECEIPT_REQUIRED],
    [ErrorCode.PAYLOAD_TOO_LARGE, 413, 'Ảnh biên lai tối đa 5 MB.'],
  ])('puts %s under the receipt image', (code, status, message) => {
    const { form, setFields } = fakeForm(PAYMENT_FIELDS);

    expect(applyPaymentError(form, apiErr(status, code), 'payment.')).toBe(true);
    expect(setFields).toHaveBeenCalledWith([{ name: ['receiptImage'], errors: [message] }]);
  });

  it('puts DISCOUNT_EXHAUSTED under the discount code only when the form has it', () => {
    const err = apiErr(422, ErrorCode.DISCOUNT_EXHAUSTED);
    const withCode = fakeForm([...PAYMENT_FIELDS, 'order.discountCode']);
    expect(applyPaymentError(withCode.form, err, 'order.')).toBe(true);
    expect(withCode.setFields).toHaveBeenCalledWith([
      { name: ['order', 'discountCode'], errors: [ERROR_MESSAGES.DISCOUNT_EXHAUSTED] },
    ]);

    const without = fakeForm(PAYMENT_FIELDS);
    expect(applyPaymentError(without.form, err, 'payment.')).toBe(false);
    expect(without.setFields).not.toHaveBeenCalled();
  });

  it('maps API fields with the prefix, keeping payment.* and receiptImage, skipping unknown fields', () => {
    const { form, setFields } = fakeForm([...PAYMENT_FIELDS, 'order.planId']);
    const err = apiErr(400, ErrorCode.VALIDATION_ERROR, {
      fields: [
        { field: 'planId', message: 'Chọn gói.' },
        { field: 'payment.paidAt', message: 'Ngày nhận không được sau hôm nay.' },
        { field: 'receiptImage', message: 'Ảnh biên lai chỉ nhận JPEG, PNG hoặc WebP.' },
        { field: 'customerId', message: 'Khách không hợp lệ.' },
      ],
    });

    expect(applyPaymentError(form, err, 'order.')).toBe(true);
    expect(setFields).toHaveBeenCalledWith([
      { name: ['order', 'planId'], errors: ['Chọn gói.'] },
      { name: ['payment', 'paidAt'], errors: ['Ngày nhận không được sau hôm nay.'] },
      { name: ['receiptImage'], errors: ['Ảnh biên lai chỉ nhận JPEG, PNG hoặc WebP.'] },
    ]);
  });

  it('maps the flat fields of POST /orders/:id/confirm under payment', () => {
    const { form, setFields } = fakeForm(PAYMENT_FIELDS);
    const err = apiErr(400, ErrorCode.VALIDATION_ERROR, {
      fields: [{ field: 'amountReceived', message: 'Nhập số tiền thực nhận.' }],
    });

    expect(applyPaymentError(form, err, 'payment.')).toBe(true);
    expect(setFields).toHaveBeenCalledWith([
      { name: ['payment', 'amountReceived'], errors: ['Nhập số tiền thực nhận.'] },
    ]);
  });

  it('returns false for other errors', () => {
    const { form, setFields } = fakeForm(PAYMENT_FIELDS);

    expect(applyPaymentError(form, apiErr(409, ErrorCode.ORDER_NOT_PENDING), 'payment.')).toBe(
      false,
    );
    expect(applyPaymentError(form, new Error('mạng'), 'payment.')).toBe(false);
    expect(setFields).not.toHaveBeenCalled();
  });
});

describe('termsLabel and confirmButtonText', () => {
  it('names the plan, or the manual duration', () => {
    expect(termsLabel('Gói 1 tháng', { durationValue: 1, durationUnit: 'MONTH' })).toBe(
      'Gói 1 tháng',
    );
    expect(termsLabel(null, { durationValue: 15, durationUnit: 'DAY' })).toBe('15 ngày');
  });

  it('says kích hoạt or gia hạn after the amount', () => {
    expect(confirmButtonText(450_000, false)).toBe(
      `Xác nhận đã thu ${formatVnd(450_000)} & gia hạn`,
    );
    expect(confirmButtonText(undefined, true)).toBe(`Xác nhận đã thu ${formatVnd(0)} & kích hoạt`);
  });
});
