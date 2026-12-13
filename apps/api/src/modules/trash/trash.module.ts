import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module';
import { FilesModule } from '../files/files.module';
import { TrashController } from './trash.controller';
import { TrashService } from './trash.service';

/**
 * Thùng rác (`/api/admin/trash`, Story 7.1). File Excel (`format=xlsx`) ghi qua `ExportService` của
 * `ExportsModule`; ảnh biên lai của khách bị xóa vĩnh viễn xóa qua `FILE_STORAGE` của `FilesModule`;
 * khóa `lockPlans` / `lockUserTokens` là hàm export của module gói / đăng nhập (không cần import
 * module). PrismaService, CustomerScopeService, AuditService, AdminUserCache, CLOCK lấy từ module
 * toàn cục.
 */
@Module({
  imports: [ExportsModule, FilesModule],
  controllers: [TrashController],
  providers: [TrashService],
})
export class TrashModule {}
