import { DEFAULT_IPV6_SUBNET_PREFIX, normalizeIp } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * IP thật của client (architecture mục 11), dùng chung cho throttler và khóa đăng nhập tạm.
 * - `req.ips[0]`: hop cuối của `X-Forwarded-For` do proxy (Caddy) thêm, nhờ `trust proxy` = 1;
 *   không có proxy thì `req.ip`. `req.ip` chỉ `undefined` khi socket đã đóng: trả `unknown`.
 * - Chuẩn hóa như ThrottlerGuard mặc định: IPv4-mapped IPv6 về IPv4, IPv6 gộp theo subnet.
 */
export function clientIp(
  req: Pick<Request, 'ips' | 'ip'>,
  ipv6SubnetPrefix: number = DEFAULT_IPV6_SUBNET_PREFIX,
): string {
  const ip = req.ips[0] ?? req.ip ?? 'unknown';
  return normalizeIp(ip, ipv6SubnetPrefix);
}
