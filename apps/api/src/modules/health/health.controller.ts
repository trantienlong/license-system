import { Controller, Get } from '@nestjs/common';

export interface HealthStatus {
  status: 'ok';
}

/** Chỉ báo tiến trình còn sống. Kiểm tra DB làm ở Story 7.3. */
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthStatus {
    return { status: 'ok' };
  }
}
