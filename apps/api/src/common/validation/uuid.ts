import { entityIdSchema } from '@license-system/shared';

/** Một nguồn với `packages/shared` (`schemas/ids.ts`): re-export cho code api đang dùng. */
export { UUID_PATTERN } from '@license-system/shared';

/**
 * id ở dạng chữ thường như trong DB và trong token nếu `raw` qua `entityIdSchema` (UUID, schema Zod
 * của `packages/shared`); ngược lại null. Gọi trước khi chạm DB để id sai dạng ở path trả 404 như id
 * không tồn tại (không phải 400, không phải 500 của Prisma).
 */
export function parseUuid(raw: unknown): string | null {
  const result = entityIdSchema.safeParse(raw);
  return result.success ? result.data : null;
}
