import {
  type Announcement,
  AnnouncementLevel,
  AnnouncementTarget,
} from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

/** `startsAt` mặc định: 01/12/2026 07:00 giờ VN, trong quá khứ so với các mốc `NOW` của e2e. */
export const DEFAULT_ANNOUNCEMENT_STARTS_AT = new Date('2026-12-01T00:00:00.000Z');

export interface CreateAnnouncementInput {
  /** Người tạo (bắt buộc): với `OWNER` là người phụ trách các khách nhận thông báo. */
  createdById: string;
  /** Mặc định `Thông báo <n>`. */
  title?: string;
  /** Mặc định `Nội dung <n>`. */
  content?: string;
  level?: AnnouncementLevel;
  target?: AnnouncementTarget;
  planId?: string | null;
  /** Mặc định `DEFAULT_ANNOUNCEMENT_STARTS_AT`. */
  startsAt?: Date;
  endsAt?: Date | null;
  isActive?: boolean;
  deletedAt?: Date | null;
  /** Mặc định giờ của DB lúc tạo (`now()`). */
  createdAt?: Date;
}

let sequence = 0;

/**
 * Tạo `Announcement` thẳng qua Prisma, không ghi nhật ký (mặc định: `ALL`, `INFO`, đang bật, bắt
 * đầu ở `DEFAULT_ANNOUNCEMENT_STARTS_AT`, không hết hạn, chưa xóa). Ghi đè được mọi cột.
 */
export function createAnnouncement(
  prisma: PrismaService,
  { createdById, ...input }: CreateAnnouncementInput,
): Promise<Announcement> {
  sequence += 1;
  return prisma.announcement.create({
    data: {
      title: `Thông báo ${sequence}`,
      content: `Nội dung ${sequence}`,
      level: AnnouncementLevel.INFO,
      target: AnnouncementTarget.ALL,
      isActive: true,
      startsAt: DEFAULT_ANNOUNCEMENT_STARTS_AT,
      createdById,
      ...input,
    },
  });
}
