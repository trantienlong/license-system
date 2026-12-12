import { ErrorCode, type SmtpSettings } from '@license-system/shared';
import type { PinoLogger } from 'nestjs-pino';
import { createTransport } from 'nodemailer';
import { AppException } from '../../common/errors/app.exception';
import type { SettingsService } from './settings.service';
import {
  SMTP_TEST_SUBJECT,
  SMTP_TEST_TEXT,
  SmtpMailService,
  isSmtpConfigured,
  smtpErrorReason,
} from './smtp-mail.service';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const createTransportMock = jest.mocked(createTransport);
const PASSWORD = 'Smtp-Secret-1';
const SMTP: SmtpSettings = {
  host: 'smtp.example.com',
  port: 587,
  user: 'mailer',
  pass: PASSWORD,
  from: 'noreply@example.com',
};
const MESSAGE = { to: 'nhan@example.com', subject: 'Tiêu đề', text: 'Nội dung' };

interface SetupOptions {
  /** Cấu hình `getSmtpWithPassword` trả về (mật khẩu đã giải mã). */
  smtp?: SmtpSettings;
  /** `getSmtpWithPassword` ném lỗi này (ví dụ mật khẩu không giải mã được). */
  decryptError?: Error;
  /** `sendMail` ném lỗi này. */
  sendError?: unknown;
}

/** Service với SettingsService, logger và transport nodemailer giả. `steps` ghi thứ tự các bước. */
function setup({ smtp = SMTP, decryptError, sendError }: SetupOptions = {}) {
  const steps: string[] = [];
  const transport = {
    sendMail: jest.fn(() => {
      steps.push('send');
      return sendError === undefined ? Promise.resolve({}) : Promise.reject(sendError);
    }),
    close: jest.fn(() => {
      steps.push('close');
    }),
  };
  createTransportMock.mockReset();
  createTransportMock.mockReturnValue(transport as unknown as ReturnType<typeof createTransport>);
  const settings = {
    get: jest.fn(() => Promise.resolve({ ...smtp, pass: smtp.pass === '' ? '' : 'iv:tag:data' })),
    getSmtpWithPassword: jest.fn(() =>
      decryptError ? Promise.reject(decryptError) : Promise.resolve({ ...smtp }),
    ),
  };
  const logger = { setContext: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const service = new SmtpMailService(
    settings as unknown as SettingsService,
    logger as unknown as PinoLogger,
  );
  return { service, settings, transport, logger, steps };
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

function nodemailerError(code: string): Error {
  return Object.assign(new Error(`Invalid login: 535 Authentication failed for ${PASSWORD}`), {
    code,
    response: '535 5.7.8 Authentication failed',
    command: 'AUTH PLAIN',
  });
}

describe('isSmtpConfigured', () => {
  it('needs both host and from; user and pass may be empty', () => {
    expect(isSmtpConfigured({ host: 'smtp.example.com', from: 'a@example.com' })).toBe(true);
    expect(isSmtpConfigured({ host: '', from: 'a@example.com' })).toBe(false);
    expect(isSmtpConfigured({ host: 'smtp.example.com', from: '' })).toBe(false);
    expect(isSmtpConfigured({ host: '', from: '' })).toBe(false);
  });
});

describe('smtpErrorReason', () => {
  it.each([
    ['a nodemailer code', { code: 'EAUTH' }, 'EAUTH'],
    ['a Node error code', { code: 'ERR_OSSL_BAD_DECRYPT' }, 'ERR_OSSL_BAD_DECRYPT'],
    ['an app error code', { code: 'SMTP_NOT_CONFIGURED' }, 'SMTP_NOT_CONFIGURED'],
    ['no code', new Error('Chuỗi mã hóa sai định dạng'), 'UNKNOWN'],
    ['a lowercase code', { code: 'eauth' }, 'UNKNOWN'],
    ['a code with spaces', { code: 'E AUTH' }, 'UNKNOWN'],
    ['a numeric code', { code: 535 }, 'UNKNOWN'],
    ['a string', 'EAUTH', 'UNKNOWN'],
    ['null', null, 'UNKNOWN'],
  ])('returns the reason of %s', (_name, err, reason) => {
    expect(smtpErrorReason(err)).toBe(reason);
  });
});

describe('SmtpMailService', () => {
  describe('isConfigured', () => {
    it('reads the stored group without decrypting the password', async () => {
      const { service, settings } = setup();
      await expect(service.isConfigured()).resolves.toBe(true);
      expect(settings.get).toHaveBeenCalledWith('smtp');
      expect(settings.getSmtpWithPassword).not.toHaveBeenCalled();
    });

    it.each([
      ['the host is empty', { ...SMTP, host: '' }],
      ['the sender is empty', { ...SMTP, from: '' }],
    ])('is false when %s', async (_name, smtp) => {
      await expect(setup({ smtp }).service.isConfigured()).resolves.toBe(false);
    });

    it('is true for a relay without user and password', async () => {
      await expect(
        setup({ smtp: { ...SMTP, user: '', pass: '' } }).service.isConfigured(),
      ).resolves.toBe(true);
    });
  });

  describe('send', () => {
    it('sends with timeouts, STARTTLS port, the decrypted password, then closes the transport', async () => {
      const { service, transport, steps } = setup();

      await service.send(MESSAGE);

      expect(createTransportMock).toHaveBeenCalledTimes(1);
      expect(createTransportMock).toHaveBeenCalledWith({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        auth: { user: 'mailer', pass: PASSWORD },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      expect(transport.sendMail).toHaveBeenCalledWith({
        from: 'noreply@example.com',
        to: 'nhan@example.com',
        subject: 'Tiêu đề',
        text: 'Nội dung',
      });
      expect(steps).toEqual(['send', 'close']);
    });

    it('uses implicit TLS on port 465', async () => {
      const { service } = setup({ smtp: { ...SMTP, port: 465 } });
      await service.send(MESSAGE);
      expect(createTransportMock.mock.calls[0]?.[0]).toMatchObject({ port: 465, secure: true });
    });

    it('sends without AUTH when the user is empty', async () => {
      const { service } = setup({ smtp: { ...SMTP, user: '', pass: '' } });
      await service.send(MESSAGE);
      expect(createTransportMock.mock.calls[0]?.[0]).not.toHaveProperty('auth');
    });

    it('rethrows a nodemailer error as is and still closes the transport', async () => {
      const error = nodemailerError('EAUTH');
      const { service, steps } = setup({ sendError: error });

      await expect(service.send(MESSAGE)).rejects.toBe(error);
      expect(steps).toEqual(['send', 'close']);
    });

    it('rethrows a decrypt error without creating a transport', async () => {
      const error = new Error('Chuỗi mã hóa sai định dạng');
      const { service } = setup({ decryptError: error });

      await expect(service.send(MESSAGE)).rejects.toBe(error);
      expect(createTransportMock).not.toHaveBeenCalled();
    });

    it.each([
      ['the host is empty', { ...SMTP, host: '' }],
      ['the sender is empty', { ...SMTP, from: '' }],
    ])('answers 400 SMTP_NOT_CONFIGURED when %s, without connecting', async (_name, smtp) => {
      const { service } = setup({ smtp });

      const err = await errorOf(service.send(MESSAGE));

      expect(err.getStatus()).toBe(400);
      expect(err.code).toBe(ErrorCode.SMTP_NOT_CONFIGURED);
      expect(createTransportMock).not.toHaveBeenCalled();
    });

    it('answers 400 SMTP_NOT_CONFIGURED before decrypting, even when the password cannot be decrypted', async () => {
      const { service, settings } = setup({
        smtp: { ...SMTP, host: '' },
        decryptError: new Error('Chuỗi mã hóa sai định dạng'),
      });

      const err = await errorOf(service.send(MESSAGE));

      expect(err.getStatus()).toBe(400);
      expect(err.code).toBe(ErrorCode.SMTP_NOT_CONFIGURED);
      expect(settings.getSmtpWithPassword).not.toHaveBeenCalled();
      expect(createTransportMock).not.toHaveBeenCalled();
    });
  });

  describe('sendTest', () => {
    it('sends the test email to the recipient', async () => {
      const { service, transport, logger } = setup();

      await service.sendTest('nhan@example.com');

      expect(transport.sendMail).toHaveBeenCalledWith({
        from: SMTP.from,
        to: 'nhan@example.com',
        subject: SMTP_TEST_SUBJECT,
        text: SMTP_TEST_TEXT,
      });
      expect(SMTP_TEST_SUBJECT).toBe('Email thử từ License Admin');
      expect(SMTP_TEST_TEXT).toBe('Cấu hình SMTP của License Admin gửi được email.');
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it.each([
      ['a rejected AUTH', { sendError: nodemailerError('EAUTH') }, 'EAUTH'],
      ['a closed port', { sendError: nodemailerError('ESOCKET') }, 'ESOCKET'],
      ['an error without code', { sendError: new Error(PASSWORD) }, 'UNKNOWN'],
      ['an undecryptable password', { decryptError: new Error('bad') }, 'UNKNOWN'],
    ])('answers 502 SMTP_SEND_FAILED for %s and logs only the reason', async (_n, opts, reason) => {
      const { service, logger } = setup(opts);

      const err = await errorOf(service.sendTest('nhan@example.com'));

      expect(err.getStatus()).toBe(502);
      expect(err.code).toBe(ErrorCode.SMTP_SEND_FAILED);
      expect(err.message).toBe('Không gửi được email. Kiểm tra lại cấu hình SMTP.');
      expect(err.details).toStrictEqual({ reason });
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith({ reason }, expect.any(String));
      expect(JSON.stringify([err, err.details, logger.warn.mock.calls])).not.toContain(PASSWORD);
    });

    it.each([
      ['the host is empty', {}],
      [
        'the host is empty and the password cannot be decrypted',
        { decryptError: new Error('bad') },
      ],
    ])('lets SMTP_NOT_CONFIGURED through as 400 without logging when %s', async (_n, opts) => {
      const { service, logger } = setup({ smtp: { ...SMTP, host: '' }, ...opts });

      const err = await errorOf(service.sendTest('nhan@example.com'));

      expect(err.getStatus()).toBe(400);
      expect(err.code).toBe(ErrorCode.SMTP_NOT_CONFIGURED);
      expect(logger.warn).not.toHaveBeenCalled();
    });
  });
});
