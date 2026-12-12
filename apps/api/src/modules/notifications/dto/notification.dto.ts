import { notificationListQuerySchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { notificationListQuerySchema };

/** Query của `GET /notifications`. */
export class NotificationListQueryDto extends createZodDto(notificationListQuerySchema) {}
