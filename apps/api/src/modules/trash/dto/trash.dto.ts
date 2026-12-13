import { trashListQuerySchema, trashParamsSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { trashListQuerySchema, trashParamsSchema };

/** Query của `GET /trash`: `type` bắt buộc, phân trang, `format=xlsx`. */
export class TrashListQueryDto extends createZodDto(trashListQuerySchema) {}

/** Tham số đường dẫn `:type/:id` của khôi phục và xóa vĩnh viễn. */
export class TrashParamsDto extends createZodDto(trashParamsSchema) {}
