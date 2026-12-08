import { bankSettingsSchema, licenseSettingsSchema } from '@license-system/shared';
import type { RuleObject } from 'antd/es/form';
import { describe, expect, it } from 'vitest';
import { zodRule, type SafeParseSchema } from './zod-rule';

function validate(schema: SafeParseSchema, value: unknown): Promise<void> | void {
  const rule = zodRule(schema) as RuleObject;
  return rule.validator?.({} as RuleObject, value, () => undefined);
}

describe('zodRule', () => {
  it('accepts a valid value', async () => {
    await expect(validate(licenseSettingsSchema.shape.warnDays, 5)).resolves.toBeUndefined();
    await expect(validate(bankSettingsSchema.shape.bin, '970436')).resolves.toBeUndefined();
  });

  it('rejects with the message of the first issue from the shared schema', async () => {
    await expect(validate(licenseSettingsSchema.shape.warnDays, 31)).rejects.toThrow(
      'Số ngày cảnh báo trước hạn phải là số nguyên từ 0 đến 30.',
    );
    await expect(validate(licenseSettingsSchema.shape.warnDays, null)).rejects.toThrow(
      'Số ngày cảnh báo trước hạn phải là số nguyên từ 0 đến 30.',
    );
    await expect(validate(bankSettingsSchema.shape.bin, undefined)).rejects.toThrow(
      'Chọn ngân hàng.',
    );
  });

  it('validates the value after the schema trims it', async () => {
    await expect(
      validate(licenseSettingsSchema.shape.transferCodePrefix, ' gh '),
    ).resolves.toBeUndefined();
    await expect(validate(licenseSettingsSchema.shape.transferCodePrefix, 'g')).rejects.toThrow(
      'Tiền tố mã chuyển khoản',
    );
  });
});
