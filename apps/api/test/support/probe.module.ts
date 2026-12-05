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
} from '@nestjs/common';
import { ErrorCode } from '@license-system/shared';
import type { Request, Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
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

@Module({ controllers: [ProbeController] })
export class ProbeModule {}
