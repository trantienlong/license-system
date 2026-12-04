import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SETTING_DEFAULTS, type SettingGroup, type SettingValues } from './defaults';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cấu hình của một nhóm: giá trị đã lưu gộp nông lên mặc định (các nhóm đều phẳng), nên khóa
   * chưa lưu lấy mặc định. Chưa có dòng thì trả bản sao của mặc định. Luôn trả object mới.
   * `smtp.pass` giữ nguyên giá trị đã lưu (giải mã thuộc Story 1.9).
   */
  async get<G extends SettingGroup>(group: G): Promise<SettingValues[G]> {
    const row = await this.prisma.setting.findUnique({
      where: { key: group },
      select: { value: true },
    });
    const stored = isPlainObject(row?.value) ? row.value : {};
    return { ...SETTING_DEFAULTS[group], ...stored } as SettingValues[G];
  }
}
