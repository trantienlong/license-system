import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, normalizeIp } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * Giới hạn theo IP thật của client (architecture mục 11).
 * - Tracker: `req.ips[0]`, tức hop cuối của `X-Forwarded-For` do proxy (Caddy) thêm, nhờ
 *   `trust proxy` = 1; không có proxy thì `req.ip`. Chuẩn hóa như ThrottlerGuard mặc định
 *   (IPv4-mapped IPv6 về IPv4, IPv6 gộp theo subnet).
 * - Khóa đếm `${name}:${tracker}`: một ngân sách chung cho mọi route của một IP. Mặc định của
 *   ThrottlerGuard ghép thêm tên class và handler, tức đếm riêng từng route.
 */
@Injectable()
export class IpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Request): Promise<string> {
    // req.ip chỉ undefined khi socket đã đóng.
    const ip = req.ips[0] ?? req.ip ?? 'unknown';
    return normalizeIp(ip, this.ipv6SubnetPrefix);
  }

  protected override generateKey(
    _context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ): string {
    return `${throttlerName}:${tracker}`;
  }
}
