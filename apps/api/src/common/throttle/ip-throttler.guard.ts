import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { clientIp } from '../http/client-ip';

/**
 * Giới hạn theo IP thật của client (architecture mục 11).
 * - Tracker: `clientIp(req)`, cùng cách lấy IP với khóa đăng nhập tạm (`LoginAttemptsService`).
 * - Khóa đếm `${name}:${tracker}`: một ngân sách chung cho mọi route của một IP. Mặc định của
 *   ThrottlerGuard ghép thêm tên class và handler, tức đếm riêng từng route.
 */
@Injectable()
export class IpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Request): Promise<string> {
    return clientIp(req, this.ipv6SubnetPrefix);
  }

  protected override generateKey(
    _context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ): string {
    return `${throttlerName}:${tracker}`;
  }
}
