import { vietQrPreviewQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { vietQrPreviewQuerySchema };

/** Query của `GET /vietqr/preview.png`: ngân hàng và số tài khoản đang nhập (chưa lưu). */
export class VietQrPreviewQueryDto extends createZodDto(vietQrPreviewQuerySchema) {}
