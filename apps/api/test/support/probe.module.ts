import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type AdminMe, AdminRole, ErrorCode } from '@license-system/shared';
import type { Request, Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { AuditEntry } from '../../src/common/audit/audit-record';
import { AuditService } from '../../src/common/audit/audit.service';
import { CurrentUser } from '../../src/common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../src/common/auth/jwt-admin.guard';
import { Roles } from '../../src/common/auth/roles.decorator';
import { RolesGuard } from '../../src/common/auth/roles.guard';
import { AppException } from '../../src/common/errors/app.exception';
import { PrismaService } from '../../src/prisma/prisma.service';

/** Chỉ dùng trong e2e: route thử cho validation, lỗi, cookie. Không có trong app thật. */
export const ProbeBodySchema = z.object({
  name: z.string().min(1),
  age: z.number().int().min(0),
});

class ProbeBodyDto extends createZodDto(ProbeBodySchema) {}

@Controller('test-probe')
export class ProbeController {
  @Post('validate')
  @HttpCode(200)
  validate(@Body() body: ProbeBodyDto): ProbeBodyDto {
    return body;
  }

  @Post('echo')
  @HttpCode(200)
  echo(): { ok: true } {
    return { ok: true };
  }

  @Get('cookies')
  cookies(@Req() req: Request): Record<string, string> {
    return req.cookies as Record<string, string>;
  }

  /** Đặt cookie để kiểm tra log che `set-cookie` của phản hồi. */
  @Get('set-cookie')
  setCookie(@Res({ passthrough: true }) res: Response): { ok: true } {
    res.cookie('s', 'setcookie-SECRET-5', { httpOnly: true });
    return { ok: true };
  }

  @Get('boom')
  boom(): never {
    throw new Error('chi tiết nội bộ');
  }

  @Get('forbidden')
  forbidden(): never {
    throw new ForbiddenException('English text');
  }

  @Get('conflict')
  conflict(): never {
    throw new AppException(409, ErrorCode.CONFLICT, { id: 'x' });
  }
}

/**
 * Lỗi Prisma thật (Story 7.2, TCCN 3): truy vấn bảng không tồn tại. Phản hồi 500 không được lộ câu
 * SQL, tên bảng hay thông điệp của PostgreSQL.
 */
export const PROBE_MISSING_TABLE = 'BangKhongTonTaiProbe';

@Controller('test-probe/db')
export class ProbeDbController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('missing-table')
  async missingTable(): Promise<unknown> {
    return this.prisma.$queryRaw`SELECT * FROM "BangKhongTonTaiProbe"`;
  }
}

/** Route thử cho `JwtAdminGuard`, `RolesGuard`, `@Roles`, `@CurrentUser`. */
@Controller('test-probe/auth')
@UseGuards(JwtAdminGuard, RolesGuard)
export class ProbeAuthController {
  @Get('admin-only')
  @Roles(AdminRole.ADMIN)
  adminOnly(@CurrentUser() user: AdminMe): AdminMe {
    return user;
  }

  @Get('any')
  any(@CurrentUser() user: AdminMe): AdminMe {
    return user;
  }
}

/**
 * Route thử cho `AuditService`: ghi body thành một dòng nhật ký, actor / IP / user agent lấy từ
 * ngữ cảnh request. `?delayMs=` chờ trước khi ghi, để hai request song song chồng lên nhau.
 */
@Controller('test-probe/audit')
@UseGuards(JwtAdminGuard)
export class ProbeAuditController {
  constructor(private readonly audit: AuditService) {}

  @Post()
  @HttpCode(204)
  async log(@Body() body: AuditEntry, @Query('delayMs') delayMs?: string): Promise<void> {
    if (delayMs) {
      await new Promise((resolve) => setTimeout(resolve, Number(delayMs)));
    }
    await this.audit.log(body);
  }
}

@Module({
  controllers: [ProbeController, ProbeAuthController, ProbeAuditController, ProbeDbController],
})
export class ProbeModule {}
