import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  AdminRole,
  type AuditActor,
  type AuditLogItem,
  type Paginated,
} from '@license-system/shared';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

/**
 * API đọc nhật ký thao tác (`/api/admin/audit-logs`, chỉ ADMIN). Chỉ có GET: nhật ký không sửa,
 * không xóa được (FR-122), nên PUT / PATCH / DELETE / POST trả 404.
 */
@Controller('admin/audit-logs')
@UseGuards(JwtAdminGuard, RolesGuard)
@Roles(AdminRole.ADMIN)
export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  @Get()
  list(@Query() query: AuditLogQueryDto): Promise<Paginated<AuditLogItem>> {
    return this.auditLogs.list(query);
  }

  @Get('actors')
  actors(): Promise<AuditActor[]> {
    return this.auditLogs.actors();
  }
}
