import type { FormRule } from 'antd';

/** Phần của một schema Zod mà `zodRule` dùng (admin không phụ thuộc trực tiếp gói `zod`). */
export interface SafeParseSchema {
  safeParse(
    value: unknown,
  ): { success: true } | { success: false; error: { issues: readonly { message: string }[] } };
}

/**
 * Rule antd kiểm tra giá trị của ô bằng schema Zod dùng chung với API (ví dụ
 * `licenseSettingsSchema.shape.warnDays`): ô sai thì báo thông điệp của lỗi đầu tiên, để form và
 * API báo cùng một câu.
 */
export function zodRule(schema: SafeParseSchema): FormRule {
  return {
    validator: (_rule, value: unknown) => {
      const result = schema.safeParse(value);
      if (result.success) {
        return Promise.resolve();
      }
      return Promise.reject(new Error(result.error.issues[0]?.message));
    },
  };
}
