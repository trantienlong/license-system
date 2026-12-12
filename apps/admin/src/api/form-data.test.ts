import { describe, expect, it } from 'vitest';
import { toFormData } from './form-data';

describe('toFormData', () => {
  it('keeps top-level keys and nests one level as parent[child], dropping null and undefined', () => {
    const form = toFormData({
      customerId: 'c1',
      planId: 'p1',
      note: null,
      discountCode: undefined,
      maxDevices: 2,
      payment: {
        amountReceived: 450_000,
        paymentMethod: 'CASH',
        paidAt: '2027-01-08T02:30:00.000Z',
        extra: null,
      },
    });

    expect([...form.entries()]).toEqual([
      ['customerId', 'c1'],
      ['planId', 'p1'],
      ['maxDevices', '2'],
      ['payment[amountReceived]', '450000'],
      ['payment[paymentMethod]', 'CASH'],
      ['payment[paidAt]', '2027-01-08T02:30:00.000Z'],
    ]);
  });

  it('turns booleans into strings and sends the file as receiptImage', () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'bien-lai.png', { type: 'image/png' });
    const form = toFormData({ flag: false, amountReceived: 0 }, file);

    expect([...form.keys()]).toEqual(['flag', 'amountReceived', 'receiptImage']);
    expect(form.get('flag')).toBe('false');
    expect(form.get('amountReceived')).toBe('0');
    const sent = form.get('receiptImage') as File;
    expect(sent.name).toBe('bien-lai.png');
    expect(sent.size).toBe(3);
  });

  it('adds no file field without a file', () => {
    expect([...toFormData({ a: 'b' }).keys()]).toEqual(['a']);
  });
});
