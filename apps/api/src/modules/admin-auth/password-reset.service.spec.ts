import { createHash } from 'node:crypto';
import { AuditAction, AuditEntityType, ErrorCode } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import type { AuditService } from '../../common/audit/audit.service';
import type { AdminUserCache } from '../../common/auth/admin-user.cache';
import { verifyPassword } from '../../common/auth/password';
import { AppException } from '../../common/errors/app.exception';
import type { Clock } from '../../common/time/clock';
import type { Env } from '../../config/env';
import type { PrismaService } from '../../prisma/prisma.service';
import type { MailMessage, SmtpMailService } from '../settings/smtp-mail.service';
import type { LoginAttemptsService } from './login-attempts.service';
import {
  PasswordResetService,
  RESET_EMAIL_SUBJECT,
  hashResetToken,
  invalidateResetTokensIn,
  resetEmailText,
} from './password-reset.service';
import type { RefreshTokensService } from './refresh-tokens.service';

const USER_ID = '6f1c0000-0000-4000-8000-000000000001';
const TOKEN_ID = '8b3e0000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-09T03:00:00.000Z');
const ORIGIN = 'https://admin.example.com';
const NEW_PASSWORD = 'mat-khau-moi-456';
const RAW_TOKEN = 'raw-reset-token-from-the-link';
const CLIENT_IP = '203.0.113.7';
const USER = {
  id: USER_ID,
  username: 'an',
  fullName: 'Trần Văn An',
  email: 'an@example.com',
};
const LINK_PATTERN = /https:\/\/admin\.example\.com\/reset-password\?token=([A-Za-z0-9_-]+)/;

interface SetupOptions {
  configured?: boolean;
  /** User `findFirst` trả về (null: không có user đang hoạt động). */
  user?: typeof USER | (Omit<typeof USER, 'email'> & { email: string | null }) | null;
  /** User đọc lại dưới khóa khi ghi link (mặc định như `user`). */
  recipient?: typeof USER | (Omit<typeof USER, 'email'> & { email: string | null }) | null;
  /** Bản ghi token `findUnique` trả về theo hash. */
  token?: { id: string; adminUserId: string } | null;
  /** Số dòng của lần giành token. */
  claimed?: number;
  /** User đọc trong transaction. */
  txUser?: {
    username: string;
    isActive: boolean;
    deletedAt: Date | null;
    mustChangePassword: boolean;
  } | null;
  /** `mail.send` trả promise này. */
  sendResult?: Promise<void>;
}

/** Service với Prisma, mail, refresh token, nhật ký, cache và logger giả. `steps` ghi thứ tự. */
function setup({
  configured = true,
  user = USER,
  recipient = user,
  token = { id: TOKEN_ID, adminUserId: USER_ID },
  claimed = 1,
  txUser = { username: USER.username, isActive: true, deletedAt: null, mustChangePassword: true },
  sendResult = Promise.resolve(),
}: SetupOptions = {}) {
  const steps: string[] = [];
  const tx = {
    $executeRaw: jest.fn(() => {
      steps.push('lock');
      return Promise.resolve(1);
    }),
    passwordResetToken: {
      updateMany: jest.fn(({ where }: { where: { id?: string } }) => {
        steps.push(where.id ? 'claim' : 'use-others');
        return Promise.resolve({ count: where.id ? claimed : 2 });
      }),
      create: jest.fn(() => {
        steps.push('create-token');
        return Promise.resolve({});
      }),
    },
    adminUser: {
      findFirst: jest.fn(() => {
        steps.push('reread-user');
        return Promise.resolve(recipient);
      }),
      findUnique: jest.fn(() => {
        steps.push('read-user');
        return Promise.resolve(txUser);
      }),
      update: jest.fn(() => {
        steps.push('update');
        return Promise.resolve({});
      }),
    },
  };
  const prisma = {
    adminUser: { findFirst: jest.fn(() => Promise.resolve(user)) },
    passwordResetToken: {
      findUnique: jest.fn(() => Promise.resolve(token)),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => {
      steps.push('begin');
      return fn(tx).then((result) => {
        steps.push('commit');
        return result;
      });
    }),
  };
  const mail = {
    isConfigured: jest.fn(() => Promise.resolve(configured)),
    send: jest.fn<Promise<void>, [MailMessage]>(() => {
      steps.push('send');
      return sendResult;
    }),
  };
  const refreshTokens = {
    revokeUserTokensIn: jest.fn(() => {
      steps.push('revoke');
      return Promise.resolve(2);
    }),
  };
  const audit = {
    log: jest.fn(() => {
      steps.push('audit');
      return Promise.resolve();
    }),
  };
  const users = {
    invalidate: jest.fn(() => {
      steps.push('invalidate');
    }),
  };
  const attempts = {
    clear: jest.fn(() => {
      steps.push('clear-lock');
    }),
  };
  const logger = { setContext: jest.fn(), error: jest.fn(), warn: jest.fn() };
  const clock: Clock = { now: () => new Date(NOW) };
  const service = new PasswordResetService(
    prisma as unknown as PrismaService,
    clock,
    { ADMIN_ORIGIN: ORIGIN } as Env,
    mail as unknown as SmtpMailService,
    refreshTokens as unknown as RefreshTokensService,
    attempts as unknown as LoginAttemptsService,
    audit as unknown as AuditService,
    users as unknown as AdminUserCache,
    logger as unknown as PinoLogger,
  );
  return { service, prisma, tx, mail, refreshTokens, attempts, audit, users, logger, steps };
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }
  throw new Error('expected an AppException');
}

/** Chờ các callback promise đang xếp hàng chạy xong (gửi email chạy nền). */
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('hashResetToken', () => {
  it('is the sha256 hex of the token', () => {
    expect(hashResetToken('abc')).toBe(createHash('sha256').update('abc').digest('hex'));
    expect(hashResetToken('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('invalidateResetTokensIn (Story 7.2)', () => {
  it('marks every unused reset token of the user as used now and returns the count', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const now = new Date('2026-12-14T03:00:00.000Z');

    await expect(
      invalidateResetTokensIn({ passwordResetToken: { updateMany } } as never, USER_ID, now),
    ).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { adminUserId: USER_ID, usedAt: null },
      data: { usedAt: now },
    });
  });
});

describe('resetEmailText', () => {
  it('greets the user, names the account, gives the link and the 30-minute rule', () => {
    expect(resetEmailText(USER, `${ORIGIN}/reset-password?token=t`)).toBe(
      [
        'Xin chào Trần Văn An,',
        '',
        'Có yêu cầu đặt lại mật khẩu cho tài khoản an. Mở link dưới đây để đặt mật khẩu mới. Link hết hạn sau 30 phút và chỉ dùng được một lần.',
        '',
        `${ORIGIN}/reset-password?token=t`,
        '',
        'Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại vẫn giữ nguyên.',
      ].join('\n'),
    );
  });
});

describe('PasswordResetService.status', () => {
  it.each([true, false])('returns exactly { enabled: %s }', async (configured) => {
    await expect(setup({ configured }).service.status()).resolves.toStrictEqual({
      enabled: configured,
    });
  });
});

describe('PasswordResetService.request', () => {
  it('stores only the hash of a fresh token for 30 minutes and emails the link to the user', async () => {
    const { service, prisma, tx, mail, steps } = setup();

    await service.request({ username: 'an' });
    await flush();

    // Chỉ nhân viên nhận link (Story 7.2, FR-04): ADMIN quên mật khẩu dùng CLI.
    expect(prisma.adminUser.findFirst).toHaveBeenCalledWith({
      where: { username: 'an', role: 'STAFF', deletedAt: null, isActive: true },
      select: { id: true, username: true, fullName: true, email: true },
    });
    // Link ghi dưới khóa theo user, sau khi đọc lại user (Story 7.2).
    expect(steps).toEqual(['begin', 'lock', 'reread-user', 'create-token', 'commit', 'send']);
    expect(tx.adminUser.findFirst).toHaveBeenCalledWith({
      where: { id: USER_ID, role: 'STAFF', deletedAt: null, isActive: true },
      select: { id: true, username: true, fullName: true, email: true },
    });
    const [[message]] = mail.send.mock.calls;
    expect(message).toMatchObject({ to: USER.email, subject: RESET_EMAIL_SUBJECT });
    expect(RESET_EMAIL_SUBJECT).toBe('Đặt lại mật khẩu License Admin');
    const token = LINK_PATTERN.exec(message.text)?.[1];
    expect(token).toBeDefined();
    expect(Buffer.from(token!, 'base64url')).toHaveLength(32);
    expect(message.text).toBe(resetEmailText(USER, `${ORIGIN}/reset-password?token=${token}`));

    const [[create]] = tx.passwordResetToken.create.mock.calls as unknown as [
      [{ data: Record<string, unknown> }],
    ];
    expect(create.data).toStrictEqual({
      adminUserId: USER_ID,
      tokenHash: hashResetToken(token!),
      expiresAt: new Date(NOW.getTime() + 30 * 60_000),
      createdAt: NOW,
    });
    expect(JSON.stringify(create)).not.toContain(token);
  });

  it('returns before the email is sent', async () => {
    const { service, mail } = setup({ sendResult: new Promise<void>(() => undefined) });

    await expect(service.request({ username: 'an' })).resolves.toBeUndefined();
    expect(mail.send).toHaveBeenCalledTimes(1);
  });

  it('logs a failed send with the user id and the error code only', async () => {
    const failure = Object.assign(new Error('Invalid login: 535 for an@example.com'), {
      code: 'EAUTH',
    });
    const { service, logger, mail } = setup({ sendResult: Promise.reject(failure) });

    await expect(service.request({ username: 'an' })).resolves.toBeUndefined();
    await flush();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      { adminUserId: USER_ID, reason: 'EAUTH' },
      expect.any(String),
    );
    const token = LINK_PATTERN.exec(mail.send.mock.calls[0]![0].text)![1]!;
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(token);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('reset-password');
  });

  it.each([
    ['SMTP is not configured', { configured: false }],
    ['no active user has the username', { user: null }],
    ['the user has no email', { user: { ...USER, email: null } }],
    ['the user has an empty email', { user: { ...USER, email: '' } }],
  ])('does nothing when %s', async (_name, options) => {
    const { service, tx, mail } = setup(options);

    await expect(service.request({ username: 'an' })).resolves.toBeUndefined();
    await flush();

    expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
  });

  // Story 7.2 (TCCN 12): đổi email, tắt, xóa mềm commit giữa lúc tìm user và lúc ghi link.
  it('writes no link when the user is gone under the lock', async () => {
    const { service, tx, mail, steps } = setup({ recipient: null });

    await expect(service.request({ username: 'an' })).resolves.toBeUndefined();
    await flush();

    expect(steps).toEqual(['begin', 'lock', 'reread-user', 'commit']);
    expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('mails the link to the email read again under the lock, not the one read before', async () => {
    const { service, mail } = setup({ recipient: { ...USER, email: 'moi@example.com' } });

    await service.request({ username: 'an' });
    await flush();

    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(mail.send.mock.calls[0]![0].to).toBe('moi@example.com');
  });

  it('does not look the user up when SMTP is not configured', async () => {
    const { service, prisma } = setup({ configured: false });
    await service.request({ username: 'an' });
    expect(prisma.adminUser.findFirst).not.toHaveBeenCalled();
  });
});

describe('PasswordResetService.reset', () => {
  it('locks, claims the token, swaps the password, revokes every session, uses other tokens, audits, then clears the cache and the login lock', async () => {
    const { service, prisma, tx, refreshTokens, attempts, audit, users, steps } = setup();

    await service.reset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CLIENT_IP);

    expect(prisma.passwordResetToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashResetToken(RAW_TOKEN) },
      select: { id: true, adminUserId: true },
    });
    expect(steps).toEqual([
      'begin',
      'lock',
      'claim',
      'read-user',
      'update',
      'revoke',
      'use-others',
      'audit',
      'commit',
      'invalidate',
      'clear-lock',
    ]);
    expect(tx.passwordResetToken.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: TOKEN_ID, usedAt: null, expiresAt: { gt: NOW } },
      data: { usedAt: NOW },
    });
    expect(tx.passwordResetToken.updateMany).toHaveBeenNthCalledWith(2, {
      where: { adminUserId: USER_ID, usedAt: null },
      data: { usedAt: NOW },
    });

    const [[update]] = tx.adminUser.update.mock.calls as unknown as [
      [{ where: object; data: { passwordHash: string; mustChangePassword: boolean } }],
    ];
    expect(update.where).toEqual({ id: USER_ID });
    expect(update.data.mustChangePassword).toBe(false);
    await expect(verifyPassword(update.data.passwordHash, NEW_PASSWORD)).resolves.toBe(true);

    expect(refreshTokens.revokeUserTokensIn).toHaveBeenCalledWith(tx, USER_ID);
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: AuditAction.PASSWORD_RESET,
        entityType: AuditEntityType.ADMIN_USER,
        entityId: USER_ID,
        before: { mustChangePassword: true },
        after: { mustChangePassword: false },
      },
      tx,
    );
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain(RAW_TOKEN);
    expect(users.invalidate).toHaveBeenCalledWith(USER_ID);
    expect(attempts.clear).toHaveBeenCalledWith(USER.username, CLIENT_IP);
  });

  it('answers 400 RESET_TOKEN_INVALID for an unknown token without hashing or a transaction', async () => {
    const { service, prisma } = setup({ token: null });

    const err = await errorOf(
      service.reset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CLIENT_IP),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.RESET_TOKEN_INVALID);
    expect(err.message).toBe('Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng.');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers 400 RESET_TOKEN_INVALID when the token is used or expired, changing nothing', async () => {
    const { service, steps, users, attempts } = setup({ claimed: 0 });

    const err = await errorOf(
      service.reset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CLIENT_IP),
    );

    expect(err.code).toBe(ErrorCode.RESET_TOKEN_INVALID);
    expect(steps).toEqual(['begin', 'lock', 'claim']);
    expect(users.invalidate).not.toHaveBeenCalled();
    expect(attempts.clear).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled', { username: 'an', isActive: false, deletedAt: null, mustChangePassword: false }],
    ['deleted', { username: 'an', isActive: true, deletedAt: NOW, mustChangePassword: false }],
    ['missing', null],
  ])('answers 400 RESET_TOKEN_INVALID and rolls back when the user is %s', async (_n, txUser) => {
    const { service, steps, users, attempts } = setup({ txUser });

    const err = await errorOf(
      service.reset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CLIENT_IP),
    );

    expect(err.getStatus()).toBe(400);
    expect(err.code).toBe(ErrorCode.RESET_TOKEN_INVALID);
    // Lỗi ném trong transaction: Prisma rollback cả lần giành token.
    expect(steps).toEqual(['begin', 'lock', 'claim', 'read-user']);
    expect(users.invalidate).not.toHaveBeenCalled();
    expect(attempts.clear).not.toHaveBeenCalled();
  });
});
