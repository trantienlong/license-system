import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type SmtpSettings } from '@license-system/shared';
import { PinoLogger } from 'nestjs-pino';
import { createTransport } from 'nodemailer';
import { AppException } from '../../common/errors/app.exception';
import { SettingsService } from './settings.service';

/** Thời gian chờ kết nối TCP tới máy chủ SMTP. */
export const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
/** Thời gian chờ lời chào 220 sau khi đã kết nối. */
export const SMTP_GREETING_TIMEOUT_MS = 10_000;
/** Thời gian socket không có dữ liệu thì bỏ. */
export const SMTP_SOCKET_TIMEOUT_MS = 20_000;
/** Cổng SMTPS: TLS ngay từ đầu. Cổng khác dùng STARTTLS nếu máy chủ hỗ trợ (mặc định nodemailer). */
const SMTPS_PORT = 465;

export const SMTP_TEST_SUBJECT = 'Email thử từ License Admin';
export const SMTP_TEST_TEXT = 'Cấu hình SMTP của License Admin gửi được email.';

/** `reason` khi lỗi không có mã dạng UPPER_SNAKE (ví dụ lỗi giải mã mật khẩu). */
export const UNKNOWN_SMTP_ERROR_REASON = 'UNKNOWN';
const UPPER_SNAKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

/** Một email text thuần. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** SMTP đã cấu hình: có máy chủ và email người gửi. `user` / `pass` được để trống (relay). */
export function isSmtpConfigured(smtp: Pick<SmtpSettings, 'host' | 'from'>): boolean {
  return smtp.host !== '' && smtp.from !== '';
}

/**
 * Mã lỗi để log hoặc trả cho Admin: `err.code` khi là chuỗi UPPER_SNAKE (mã của nodemailer như
 * `EAUTH`, `ESOCKET`, `ETIMEDOUT`), còn lại `UNKNOWN`. Không bao giờ lấy thông điệp hay phản hồi
 * của máy chủ, vì chúng có thể chứa địa chỉ, tên đăng nhập.
 */
export function smtpErrorReason(err: unknown): string {
  const code: unknown =
    typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' && UPPER_SNAKE.test(code) ? code : UNKNOWN_SMTP_ERROR_REASON;
}

/**
 * Gửi email bằng cấu hình SMTP đã lưu (Story 1.9, FR-133). Mỗi lần gửi đọc lại cấu hình và tạo
 * transport mới (cấu hình có thể vừa đổi), có timeout, đóng transport sau khi gửi. Không bao giờ
 * log hay trả về mật khẩu SMTP.
 */
@Injectable()
export class SmtpMailService {
  constructor(
    private readonly settings: SettingsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(SmtpMailService.name);
  }

  /** Đã lưu máy chủ và email người gửi chưa. Không giải mã mật khẩu. */
  async isConfigured(): Promise<boolean> {
    return isSmtpConfigured(await this.settings.get('smtp'));
  }

  /**
   * Gửi một email. Chưa cấu hình: 400 `SMTP_NOT_CONFIGURED`, kiểm tra trước khi giải mã mật khẩu.
   * Mật khẩu không giải mã được hoặc nodemailer lỗi: ném tiếp lỗi gốc (người gọi tự đổi thành lỗi
   * API hoặc ghi log).
   */
  async send(message: MailMessage): Promise<void> {
    if (!(await this.isConfigured())) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.SMTP_NOT_CONFIGURED);
    }
    const smtp = await this.settings.getSmtpWithPassword();
    const transport = createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === SMTPS_PORT,
      ...(smtp.user !== '' && { auth: { user: smtp.user, pass: smtp.pass } }),
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
    try {
      await transport.sendMail({
        from: smtp.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    } finally {
      transport.close();
    }
  }

  /**
   * Email thử của trang Cấu hình (`POST /settings/smtp/test`). Chưa cấu hình: 400
   * `SMTP_NOT_CONFIGURED`. Lỗi giải mật khẩu hoặc lỗi gửi: log warn, 502 `SMTP_SEND_FAILED` với
   * `details.reason` là mã lỗi (`smtpErrorReason`), không có bí mật.
   */
  async sendTest(to: string): Promise<void> {
    try {
      await this.send({ to, subject: SMTP_TEST_SUBJECT, text: SMTP_TEST_TEXT });
    } catch (err) {
      if (err instanceof AppException) {
        throw err;
      }
      const reason = smtpErrorReason(err);
      this.logger.warn({ reason }, 'Không gửi được email thử');
      throw new AppException(HttpStatus.BAD_GATEWAY, ErrorCode.SMTP_SEND_FAILED, { reason });
    }
  }
}
