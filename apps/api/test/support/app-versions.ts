import type { AppSettings, LicenseUpdateInfo } from '@license-system/shared';
import type { AppVersion, Prisma } from '../../src/generated/prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';

/** Ngày phát hành mặc định: 01/12/2026 00:00 giờ VN. */
export const DEFAULT_RELEASED_AT = new Date('2026-11-30T17:00:00.000Z');

/** Khối `update` của envelope khi chưa cấu hình phiên bản (Story 3.4 TCCN 5). */
export const NO_UPDATE: LicenseUpdateInfo = Object.freeze({
  required: false,
  available: false,
  latest: null,
  min: null,
  url: null,
  notes: null,
});

/** Link tải mặc định của phiên bản `version`. */
export function downloadUrlOf(version: string): string {
  return `https://example.com/app-${version}.dmg`;
}

export interface CreateAppVersionInput {
  version: string;
  /** Mặc định `DEFAULT_RELEASED_AT`. */
  releasedAt?: Date;
  /** Mặc định `downloadUrlOf(version)`. */
  downloadUrl?: string;
  releaseNotes?: string | null;
}

/** Tạo dòng `AppVersion` thẳng qua Prisma (không ghi nhật ký). */
export function createAppVersion(
  prisma: PrismaService,
  {
    version,
    releasedAt = DEFAULT_RELEASED_AT,
    downloadUrl,
    releaseNotes = null,
  }: CreateAppVersionInput,
): Promise<AppVersion> {
  return prisma.appVersion.create({
    data: {
      version,
      releasedAt,
      downloadUrl: downloadUrl ?? downloadUrlOf(version),
      releaseNotes,
    },
  });
}

/** Ghi nhóm cấu hình `app` (bản mới nhất, bản tối thiểu) thẳng qua Prisma, không kiểm tra. */
export async function setAppSettings(prisma: PrismaService, value: AppSettings): Promise<void> {
  const json = { ...value } as Prisma.InputJsonObject;
  await prisma.setting.upsert({
    where: { key: 'app' },
    create: { key: 'app', value: json },
    update: { value: json },
  });
}
