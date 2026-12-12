/** Tên field file của ảnh biên lai trong multipart (Story 2.9). */
export const RECEIPT_IMAGE_FIELD = 'receiptImage';

function append(form: FormData, key: string, value: unknown): void {
  if (value === null || value === undefined) {
    return;
  }
  form.append(key, typeof value === 'string' ? value : String(value as number | boolean));
}

/**
 * Body JSON thành multipart như API nhận (Story 2.9): khóa cấp 1 giữ tên, object lồng một cấp thành
 * `cha[con]` (`payment[amountReceived]`); `null` / `undefined` bị bỏ; số, boolean thành chuỗi. Có
 * `file` thì gửi ở field `receiptImage`.
 */
export function toFormData(body: object, file?: File): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'object' && value !== null) {
      for (const [child, nested] of Object.entries(value)) {
        append(form, `${key}[${child}]`, nested);
      }
    } else {
      append(form, key, value);
    }
  }
  if (file) {
    form.append(RECEIPT_IMAGE_FIELD, file);
  }
  return form;
}
