import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { CLOCK, type Clock } from '../time/clock';

/** Payload của access token web admin. Vai trò và trạng thái luôn đọc từ DB (qua cache), không nằm trong token. */
export interface AccessTokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Access token JWT HS256 của web admin (ADR-6). `iat`, `exp` và phép kiểm tra hết hạn đều theo
 * `CLOCK`, không theo giờ hệ thống, để e2e tua giờ được.
 */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Số giây token sống (`JWT_ACCESS_TTL`), trả cho client trong `expiresIn`. */
  get ttlSeconds(): number {
    return this.env.JWT_ACCESS_TTL;
  }

  sign(userId: string): string {
    const iat = this.nowSeconds();
    const payload: AccessTokenPayload = { sub: userId, iat, exp: iat + this.ttlSeconds };
    return this.jwt.sign(payload, { algorithm: 'HS256' });
  }

  /** Payload nếu token hợp lệ (đúng HS256, đúng chữ ký, chưa hết hạn theo clock); ngược lại null. */
  verify(token: string): AccessTokenPayload | null {
    let payload: Partial<AccessTokenPayload>;
    try {
      payload = this.jwt.verify<Partial<AccessTokenPayload>>(token, {
        algorithms: ['HS256'],
        clockTimestamp: this.nowSeconds(),
      });
    } catch {
      return null;
    }
    const { sub, iat, exp } = payload;
    if (typeof sub !== 'string' || !UUID_PATTERN.test(sub)) {
      return null;
    }
    if (typeof iat !== 'number' || typeof exp !== 'number') {
      return null;
    }
    return { sub, iat, exp };
  }

  private nowSeconds(): number {
    return Math.floor(this.clock.now().getTime() / 1000);
  }
}
