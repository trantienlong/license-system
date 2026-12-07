import { randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import { type AdminLoginInput, ErrorCode } from '@license-system/shared';
import { AccessTokenService } from '../../common/auth/access-token.service';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { LoginAttemptsService } from './login-attempts.service';
import { RefreshTokensService, type RequestMeta } from './refresh-tokens.service';

/** Kết quả đăng nhập hoặc refresh. `refreshToken` chỉ đặt vào cookie, không trả trong body. */
export interface AdminSession {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

@Injectable()
export class AdminAuthService implements OnModuleInit {
  /** Hash giả cho username không tồn tại, để thời gian phản hồi tương đương user có thật. */
  private dummyHash!: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokensService,
    private readonly attempts: LoginAttemptsService,
  ) {}

  onModuleInit(): void {
    this.dummyHash = hashPassword(randomBytes(32).toString('base64url'));
    // Lỗi (nếu có) hiện ra ở lần đăng nhập dùng tới hash này, không thành unhandled rejection.
    this.dummyHash.catch(() => undefined);
  }

  /**
   * Thứ tự kiểm tra:
   * 1. Đang khóa tạm (username + IP): 423, không kiểm tra mật khẩu, không đếm thêm.
   * 2. Tìm user: ưu tiên bản ghi chưa xóa, không có thì bản ghi đã xóa gần nhất.
   * 3. Sai mật khẩu hoặc không có user: đếm sai, 401 `INVALID_CREDENTIALS` (hai trường hợp như nhau).
   * 4. Tắt hoặc đã xóa: 403 `ACCOUNT_DISABLED`, không đếm sai, không xóa bộ đếm.
   * 5. Xóa bộ đếm, cấp access token và refresh token trong họ mới.
   */
  async login(input: AdminLoginInput, meta: RequestMeta): Promise<AdminSession> {
    const { username, password } = input;
    if (this.attempts.isLocked(username, meta.ip)) {
      throw new AppException(HttpStatus.LOCKED, ErrorCode.ACCOUNT_TEMP_LOCKED);
    }

    const user = await this.prisma.adminUser.findFirst({
      where: { username },
      orderBy: { deletedAt: { sort: 'desc', nulls: 'first' } },
      select: { id: true, passwordHash: true, isActive: true, deletedAt: true },
    });
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !passwordOk) {
      this.attempts.registerFailure(username, meta.ip);
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS);
    }
    if (!user.isActive || user.deletedAt !== null) {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_DISABLED);
    }

    this.attempts.clear(username, meta.ip);
    const refreshToken = await this.refreshTokens.issue(user.id, randomUUID(), meta);
    return this.session(user.id, refreshToken);
  }

  async refresh(rawToken: string | undefined, meta: RequestMeta): Promise<AdminSession> {
    const { adminUserId, token } = await this.refreshTokens.rotate(rawToken, meta);
    return this.session(adminUserId, token);
  }

  /**
   * Thu hồi cả họ của refresh token trong cookie (nếu có), trong transaction khóa theo user nên
   * không token nào của họ sống sót kể cả khi một lần refresh chạy song song. Không có hoặc không
   * tìm thấy thì thôi.
   */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) {
      return;
    }
    const token = await this.refreshTokens.findByToken(rawToken);
    if (token) {
      await this.refreshTokens.revokeFamily(token.adminUserId, token.familyId);
    }
  }

  private session(adminUserId: string, refreshToken: string): AdminSession {
    return {
      accessToken: this.accessTokens.sign(adminUserId),
      expiresIn: this.accessTokens.ttlSeconds,
      refreshToken,
    };
  }
}
