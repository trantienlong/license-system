import { randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  type AdminChangePasswordInput,
  type AdminLoginInput,
  type AdminMe,
  AuditAction,
  AuditEntityType,
  ErrorCode,
} from '@license-system/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AccessTokenService } from '../../common/auth/access-token.service';
import { toAdminMe } from '../../common/auth/admin-request';
import { AdminUserCache } from '../../common/auth/admin-user.cache';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { LoginAttemptsService } from './login-attempts.service';
import { RefreshTokensService, type RequestMeta, lockUserTokens } from './refresh-tokens.service';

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
    private readonly audit: AuditService,
    private readonly users: AdminUserCache,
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

  /**
   * Người dùng tự đổi mật khẩu (FR-03). `rawRefreshToken` là cookie của request, để giữ phiên hiện
   * tại.
   * 1. Đọc user thẳng từ DB (không qua `AdminUserCache`). Mật khẩu hiện tại sai: 400
   *    `INVALID_CURRENT_PASSWORD` (không phải 401, để interceptor của web admin không làm mới
   *    token rồi gửi lại).
   * 2. Băm mật khẩu mới ngoài transaction (Argon2 chậm). Họ cần giữ là họ của refresh token trong
   *    cookie nếu token đó thuộc user này; còn lại thu hồi hết.
   * 3. Transaction khóa theo user (`lockUserTokens`): ghi hash mới và tắt `mustChangePassword` chỉ
   *    khi hash chưa đổi kể từ bước 1 (không thì request khác vừa đổi mật khẩu: 409 `CONFLICT`),
   *    thu hồi refresh token của các họ khác, ghi nhật ký `PASSWORD_CHANGE`.
   * 4. Sau commit xóa cache của guard để cờ có hiệu lực ngay. Trả `AdminMe` mới.
   */
  async changePassword(
    adminUserId: string,
    input: AdminChangePasswordInput,
    rawRefreshToken: string | undefined,
  ): Promise<AdminMe> {
    const user = await this.prisma.adminUser.findUnique({
      where: { id: adminUserId },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        mustChangePassword: true,
        passwordHash: true,
      },
    });
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED);
    }
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.INVALID_CURRENT_PASSWORD);
    }

    const passwordHash = await hashPassword(input.newPassword);
    const keepFamilyId = await this.currentFamilyId(adminUserId, rawRefreshToken);

    await this.prisma.$transaction(async (tx) => {
      await lockUserTokens(tx, adminUserId);
      const { count } = await tx.adminUser.updateMany({
        where: { id: adminUserId, passwordHash: user.passwordHash },
        data: { passwordHash, mustChangePassword: false },
      });
      if (count === 0) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT);
      }
      await this.refreshTokens.revokeUserTokensIn(tx, adminUserId, keepFamilyId);
      await this.audit.log(
        {
          action: AuditAction.PASSWORD_CHANGE,
          entityType: AuditEntityType.ADMIN_USER,
          entityId: adminUserId,
          before: { mustChangePassword: user.mustChangePassword },
          after: { mustChangePassword: false },
        },
        tx,
      );
    });

    this.users.invalidate(adminUserId);
    return toAdminMe({ ...user, mustChangePassword: false });
  }

  /** Họ của refresh token trong cookie nếu token đó thuộc user; thiếu, không thấy hoặc của user khác: null. */
  private async currentFamilyId(
    adminUserId: string,
    rawRefreshToken: string | undefined,
  ): Promise<string | null> {
    if (!rawRefreshToken) {
      return null;
    }
    const token = await this.refreshTokens.findByToken(rawRefreshToken);
    return token?.adminUserId === adminUserId ? token.familyId : null;
  }

  private session(adminUserId: string, refreshToken: string): AdminSession {
    return {
      accessToken: this.accessTokens.sign(adminUserId),
      expiresIn: this.accessTokens.ttlSeconds,
      refreshToken,
    };
  }
}
