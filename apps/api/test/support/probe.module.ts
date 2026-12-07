import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type AdminMe, AdminRole, ErrorCode } from '@license-system/shared';
import type { Request, Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../src/common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../src/common/auth/jwt-admin.guard';
import { Roles } from '../../src/common/auth/roles.decorator';
import { RolesGuard } from '../../src/common/auth/roles.guard';
import { AppException } from '../../src/common/errors/app.exception';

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

@Module({ controllers: [ProbeController, ProbeAuthController] })
export class ProbeModule {}
