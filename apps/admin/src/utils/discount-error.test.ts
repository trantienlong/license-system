import { DISCOUNT_REJECT_REASON_LABELS, ERROR_MESSAGES } from '@license-system/shared';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { discountErrorMessage } from './discount-error';

const config = { headers: {} } as InternalAxiosRequestConfig;

function discountInvalid(details: unknown): AxiosError {
  const data = { error: { code: 'DISCOUNT_INVALID', message: 'x', details } };
  const response = { status: 422, data, statusText: '', headers: {}, config } as AxiosResponse;
  return new AxiosError('failed', AxiosError.ERR_BAD_REQUEST, config, {}, response);
}

describe('discountErrorMessage', () => {
  it('gives the sentence of the rejection reason', () => {
    for (const [reason, label] of Object.entries(DISCOUNT_REJECT_REASON_LABELS)) {
      expect(discountErrorMessage(discountInvalid({ reason }))).toBe(label);
    }
  });

  it('falls back to the message of the code without a known reason', () => {
    for (const details of [{}, { reason: 'SOMETHING_NEW' }, { reason: 1 }]) {
      expect(discountErrorMessage(discountInvalid(details))).toBe(ERROR_MESSAGES.DISCOUNT_INVALID);
    }
  });
});
