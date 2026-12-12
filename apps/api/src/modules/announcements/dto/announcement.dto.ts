import { announcementCreateSchema, announcementUpdateSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { announcementCreateSchema, announcementUpdateSchema };

/** Body của `POST /announcements`. */
export class AnnouncementCreateDto extends createZodDto(announcementCreateSchema) {}

/** Body của `PATCH /announcements/:id`. */
export class AnnouncementUpdateDto extends createZodDto(announcementUpdateSchema) {}
