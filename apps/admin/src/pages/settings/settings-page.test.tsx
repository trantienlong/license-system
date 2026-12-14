import {
  ERROR_MESSAGES,
  ErrorCode,
  LOGO_MAX_BYTES,
  SMTP_PASSWORD_MASK,
  SMTP_PASSWORD_REENTER_MESSAGE,
  type Bank,
  type BankSettings,
  type CompanySettings,
  type LicenseSettings,
  type SmtpSettings,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../api/query-client';
import {
  ADMIN_ME,
  STAFF_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const COMPANY: CompanySettings = {
  name: 'Công ty ABC',
  address: '1 Lê Lợi',
  phone: '028 1234 5678',
  zalo: '0901',
  logoKey: null,
};
const BANK: BankSettings = { bin: '', bankName: '', accountNo: '', accountName: '' };
const LICENSE: LicenseSettings = {
  warnDays: 2,
  trialDays: 3,
  offlineGraceHours: 24,
  heartbeatIntervalMinutes: 5,
  sessionPolicy: 'KICK_OLD',
  defaultMaxDevices: 1,
  requireReceiptImage: false,
  transferCodePrefix: 'LIC',
};
const SMTP: SmtpSettings = {
  host: 'smtp.example.com',
  port: 587,
  user: 'mailer',
  pass: SMTP_PASSWORD_MASK,
  from: 'noreply@example.com',
};
const BANKS: Bank[] = [
  { bin: '970436', shortName: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại Thương Việt Nam' },
  { bin: '970418', shortName: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam' },
];
const NEW_LOGO_KEY = 'logos/2f1d6c3e-1111-4111-8111-111111111111.png';
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const CARD_TITLES = ['Công ty', 'Ngân hàng', 'License', 'SMTP', 'Khóa công khai'];
/** Khóa công khai Ed25519 dạng base64 32 byte thô (44 ký tự), như `GET /settings/public-key`. */
const PUBLIC_KEY = 'BwoNEBMWGRwfIiUoKy4xNDc6PUBDRklMT1JVWFteYWQ=';
const PUBLIC_KEY_URL = '/settings/public-key';
const VIETCOMBANK = 'Vietcombank - Ngân hàng TMCP Ngoại Thương Việt Nam';
const PREVIEW_URL = '/vietqr/preview.png';
const PREVIEW_HINT = 'Chọn ngân hàng và nhập số tài khoản để xem QR mẫu.';
/** Lâu hơn thời gian chờ ngừng gõ của khối xem trước QR (300 ms). */
const PREVIEW_SETTLE_MS = 400;

/** Handler theo `"<method> <url>"`, ghi đè phản hồi mặc định của `settingsApi`. */
type Overrides = Partial<Record<string, FakeHandler>>;

function body(config: InternalAxiosRequestConfig): Record<string, unknown> {
  return JSON.parse(config.data as string) as Record<string, unknown>;
}

/** API giả của trang Cấu hình. PUT trả lại body (như server sau khi lưu). */
function settingsApi(overrides: Overrides = {}): FakeApi {
  return mockApi((config) => {
    const key = `${config.method} ${config.url}`;
    const override = overrides[key];
    if (override) {
      return override(config);
    }
    switch (key) {
      case 'get /settings/company':
        return { status: 200, data: COMPANY };
      case 'get /settings/bank':
        return { status: 200, data: BANK };
      case 'get /settings/license':
        return { status: 200, data: LICENSE };
      case 'get /settings/smtp':
        return { status: 200, data: SMTP };
      case 'get /banks':
        return { status: 200, data: BANKS };
      case `get ${PUBLIC_KEY_URL}`:
        return { status: 200, data: { kid: 'k1', publicKey: PUBLIC_KEY } };
      case 'put /settings/company':
        return { status: 200, data: { ...body(config), logoKey: null } };
      case 'put /settings/bank':
        return { status: 200, data: { ...body(config), bankName: 'Vietcombank' } };
      case 'put /settings/license':
        return { status: 200, data: body(config) };
      case 'put /settings/smtp':
        return { status: 200, data: { ...body(config), pass: SMTP_PASSWORD_MASK } };
      case 'post /settings/company/logo':
        return { status: 200, data: { ...COMPANY, logoKey: NEW_LOGO_KEY } };
      case 'get /settings/company/logo':
      case `get ${PREVIEW_URL}`:
        return { status: 200, data: new Blob([PNG_BYTES], { type: 'image/png' }) };
      default:
        return { status: 404, data: {} };
    }
  });
}

function callsOf(api: FakeApi, method: string, url: string): InternalAxiosRequestConfig[] {
  return api.calls.filter((call) => call.method === method && call.url === url);
}

/** Card có tiêu đề `title`. */
function card(title: string): HTMLElement {
  const head = screen.getByText(title, { selector: '.ant-card-head-title' });
  const found = head.closest<HTMLElement>('.ant-card');
  if (!found) {
    throw new Error(`Không thấy Card ${title}`);
  }
  return found;
}

function saveButton(title: string): HTMLElement {
  return within(card(title)).getByRole('button', { name: 'Lưu' });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Chọn mục có tiêu đề `title` của ô Ngân hàng. */
async function chooseBank(title: string) {
  fireEvent.mouseDown(screen.getByLabelText('Ngân hàng'));
  const option = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${title}"]`);
    if (!found) {
      throw new Error(`Không thấy ${title}`);
    }
    return found;
  });
  fireEvent.click(option);
}

/** Giả `navigator.clipboard.writeText` (jsdom không có clipboard). */
function mockClipboard(writeText = vi.fn(() => Promise.resolve())) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}

/** Mở trang bằng tài khoản ADMIN và chờ cả bốn Card cấu hình có dữ liệu. */
async function renderLoaded(api: FakeApi = settingsApi()): Promise<FakeApi> {
  renderApp('/settings', { me: ADMIN_ME });
  await screen.findByLabelText('Tên công ty');
  await screen.findByLabelText('Số tài khoản');
  await screen.findByLabelText('Cảnh báo trước hạn (ngày)');
  await screen.findByLabelText('Máy chủ SMTP');
  return api;
}

/** Chọn file trong ô tải logo của Card Công ty. */
function chooseLogo(file: File) {
  const input = card('Công ty').querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error('Không thấy ô chọn file logo');
  }
  fireEvent.change(input, { target: { files: [file] } });
}

describe('SettingsPage', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });

  it('shows the five cards, the QR preview hint without an image, and the public key from its API', async () => {
    const api = await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Cấu hình' })).toBeInTheDocument();
    expect(
      Array.from(document.querySelectorAll('.ant-card-head-title')).map((el) => el.textContent),
    ).toEqual(CARD_TITLES);
    expect(within(card('Ngân hàng')).getByText('Xem trước QR mẫu')).toBeInTheDocument();
    expect(within(card('Ngân hàng')).getByText(PREVIEW_HINT)).toBeInTheDocument();
    expect(document.querySelector('canvas, img')).toBeNull();

    const publicKey = await within(card('Khóa công khai')).findByLabelText('Khóa công khai');
    expect(publicKey).toHaveValue(PUBLIC_KEY);
    expect(publicKey).toHaveAttribute('readonly');
    expect(within(card('Khóa công khai')).getByText('Mã khóa (kid): k1')).toBeInTheDocument();
    expect(within(card('Khóa công khai')).getByRole('button', { name: 'Sao chép' })).toBeEnabled();

    expect(callsOf(api, 'get', PUBLIC_KEY_URL)).toHaveLength(1);
    expect(api.calls.every((call) => call.method === 'get')).toBe(true);
  });

  it('fills each form with the saved values', async () => {
    await renderLoaded();

    expect(screen.getByLabelText('Tên công ty')).toHaveValue(COMPANY.name);
    expect(screen.getByLabelText('Số điện thoại')).toHaveValue(COMPANY.phone);
    expect(screen.getByLabelText('Cảnh báo trước hạn (ngày)')).toHaveValue('2');
    expect(screen.getByLabelText('Tiền tố mã chuyển khoản')).toHaveValue('LIC');
    expect(screen.getByLabelText('Máy chủ SMTP')).toHaveValue(SMTP.host);
    expect(screen.getByLabelText('Mật khẩu SMTP')).toHaveValue(SMTP_PASSWORD_MASK);
    expect(
      screen.getByText(
        'Để nguyên •••• nếu không đổi mật khẩu. Đổi máy chủ hoặc tài khoản thì nhập lại.',
      ),
    ).toBeInTheDocument();
    expect(within(card('Ngân hàng')).getByText('Chọn ngân hàng')).toBeInTheDocument();
    expect(within(card('Công ty')).getByText('Chưa có logo.')).toBeInTheDocument();
  });

  it('shows a Skeleton while a group loads and an Alert when it fails', async () => {
    settingsApi({
      'get /settings/license': () => new Promise<FakeReply>(() => undefined),
      'get /settings/smtp': () => apiError(500, ErrorCode.INTERNAL_ERROR),
    });
    renderApp('/settings', { me: ADMIN_ME });

    await within(card('SMTP')).findByText(ERROR_MESSAGES.INTERNAL_ERROR);
    expect(card('SMTP').querySelector('.ant-alert-error')).not.toBeNull();
    expect(card('License').querySelector('.ant-skeleton')).not.toBeNull();
    expect(within(card('License')).queryByRole('button', { name: 'Lưu' })).not.toBeInTheDocument();
    await screen.findByLabelText('Tên công ty');
  });

  describe('License card', () => {
    it('saves warnDays 5 with PUT /settings/license and confirms', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Cảnh báo trước hạn (ngày)'), {
        target: { value: '5' },
      });
      fireEvent.click(saveButton('License'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/license')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/license')[0]!)).toEqual({
        ...LICENSE,
        warnDays: 5,
      });
      expect(await screen.findByText('Đã lưu cấu hình.')).toBeInTheDocument();
    });

    it('reports 31 with the shared schema message and sends nothing', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Cảnh báo trước hạn (ngày)'), {
        target: { value: '31' },
      });
      fireEvent.click(saveButton('License'));

      expect(
        await within(card('License')).findByText(
          'Số ngày cảnh báo trước hạn phải là số nguyên từ 0 đến 30.',
        ),
      ).toBeInTheDocument();
      expect(callsOf(api, 'put', '/settings/license')).toHaveLength(0);
    });

    it('uppercases the transfer code prefix before sending', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Tiền tố mã chuyển khoản'), {
        target: { value: ' gh ' },
      });
      fireEvent.click(saveButton('License'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/license')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/license')[0]!).transferCodePrefix).toBe('GH');
      await waitFor(() =>
        expect(screen.getByLabelText('Tiền tố mã chuyển khoản')).toHaveValue('GH'),
      );
    });
  });

  describe('SMTP card', () => {
    it('builds the form from fresh data, not from an old cached group', async () => {
      // Lần mở trang trước còn cache: chưa có mật khẩu, host cũ. Trong lúc đó server đã có mật
      // khẩu và host mới.
      queryClient.setQueryData(['settings', 'smtp'], {
        ...SMTP,
        host: 'old.example.com',
        pass: '',
      });
      const api = settingsApi();
      renderApp('/settings', { me: ADMIN_ME });

      expect(screen.queryByDisplayValue('old.example.com')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Máy chủ SMTP')).toHaveValue(SMTP.host));
      expect(screen.getByLabelText('Mật khẩu SMTP')).toHaveValue(SMTP_PASSWORD_MASK);

      fireEvent.click(saveButton('SMTP'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!)).toEqual(SMTP);
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!).pass).toBe('••••');
    });

    it('sends the mask back when the password is left untouched', async () => {
      const api = await renderLoaded();

      fireEvent.click(saveButton('SMTP'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!)).toEqual(SMTP);
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!).pass).toBe('••••');
      expect(await screen.findByText('Đã lưu cấu hình.')).toBeInTheDocument();
    });

    it('sends a new password and shows the mask returned by the server', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Mật khẩu SMTP'), {
        target: { value: 'Smtp-Secret-1' },
      });
      fireEvent.click(saveButton('SMTP'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!).pass).toBe('Smtp-Secret-1');
      await waitFor(() =>
        expect(screen.getByLabelText('Mật khẩu SMTP')).toHaveValue(SMTP_PASSWORD_MASK),
      );
    });

    // Story 7.2 (TCCN 11): đổi máy chủ hoặc tài khoản thì ô mật khẩu bắt buộc nhập lại.
    it.each([
      ['Máy chủ SMTP', 'smtp.attacker.example'],
      ['Tên đăng nhập SMTP', 'other'],
    ])(
      'blocks saving when %s changes but the password stays ••••, sending nothing',
      async (label, value) => {
        const api = await renderLoaded();

        fireEvent.change(screen.getByLabelText(label), { target: { value } });
        fireEvent.click(saveButton('SMTP'));

        expect(
          await within(card('SMTP')).findByText(SMTP_PASSWORD_REENTER_MESSAGE),
        ).toBeInTheDocument();
        expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(0);

        fireEvent.change(screen.getByLabelText('Mật khẩu SMTP'), { target: { value: '' } });
        fireEvent.click(saveButton('SMTP'));
        await waitFor(() =>
          expect(within(card('SMTP')).getByText(SMTP_PASSWORD_REENTER_MESSAGE)).toBeInTheDocument(),
        );
        expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(0);
      },
    );

    it('sends the new host with the new password typed in', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Máy chủ SMTP'), {
        target: { value: 'smtp.new.example' },
      });
      fireEvent.change(screen.getByLabelText('Mật khẩu SMTP'), {
        target: { value: 'Smtp-Secret-2' },
      });
      fireEvent.click(saveButton('SMTP'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!)).toEqual({
        ...SMTP,
        host: 'smtp.new.example',
        pass: 'Smtp-Secret-2',
      });
      expect(screen.queryByText(SMTP_PASSWORD_REENTER_MESSAGE)).not.toBeInTheDocument();
    });

    it('sends the mask when only the port changes', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Cổng'), { target: { value: '465' } });
      fireEvent.click(saveButton('SMTP'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/smtp')[0]!)).toEqual({
        ...SMTP,
        port: 465,
        pass: SMTP_PASSWORD_MASK,
      });
    });

    it('sends a test email to the trimmed recipient with POST /settings/smtp/test', async () => {
      const api = await renderLoaded(
        settingsApi({ 'post /settings/smtp/test': () => ({ status: 204 }) }),
      );

      expect(within(card('SMTP')).getByText('Gửi bằng cấu hình đã lưu.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Email nhận thử'), {
        target: { value: ' nhan@example.com ' },
      });
      fireEvent.click(within(card('SMTP')).getByRole('button', { name: 'Gửi email thử' }));

      await waitFor(() => expect(callsOf(api, 'post', '/settings/smtp/test')).toHaveLength(1));
      expect(body(callsOf(api, 'post', '/settings/smtp/test')[0]!)).toStrictEqual({
        to: 'nhan@example.com',
      });
      expect(await screen.findByText('Đã gửi email thử.')).toBeInTheDocument();
      // Gửi thử không lưu cấu hình.
      expect(callsOf(api, 'put', '/settings/smtp')).toHaveLength(0);
    });

    it.each([
      [
        '502 SMTP_SEND_FAILED',
        apiError(502, ErrorCode.SMTP_SEND_FAILED),
        ERROR_MESSAGES.SMTP_SEND_FAILED,
      ],
      [
        '400 SMTP_NOT_CONFIGURED',
        apiError(400, ErrorCode.SMTP_NOT_CONFIGURED),
        ERROR_MESSAGES.SMTP_NOT_CONFIGURED,
      ],
    ] as const)('shows the Vietnamese message of %s', async (_name, reply, text) => {
      await renderLoaded(settingsApi({ 'post /settings/smtp/test': () => reply }));

      fireEvent.change(screen.getByLabelText('Email nhận thử'), {
        target: { value: 'nhan@example.com' },
      });
      fireEvent.click(within(card('SMTP')).getByRole('button', { name: 'Gửi email thử' }));

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByText('Đã gửi email thử.')).not.toBeInTheDocument();
    });

    it('rejects an invalid recipient with the shared schema message and sends nothing', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Email nhận thử'), { target: { value: 'abc' } });
      fireEvent.click(within(card('SMTP')).getByRole('button', { name: 'Gửi email thử' }));

      expect(await within(card('SMTP')).findByText('Email nhận không hợp lệ.')).toBeInTheDocument();
      expect(callsOf(api, 'post', '/settings/smtp/test')).toHaveLength(0);
    });
  });

  describe('Bank card', () => {
    it('lists the banks of GET /banks and saves bin, accountNo and accountName', async () => {
      const api = await renderLoaded();

      fireEvent.mouseDown(screen.getByLabelText('Ngân hàng'));
      const option = await waitFor(() => {
        const found = document.querySelector<HTMLElement>(
          `.ant-select-item-option[title="${VIETCOMBANK}"]`,
        );
        if (!found) {
          throw new Error('Không thấy Vietcombank');
        }
        return found;
      });
      expect(
        document.querySelector(
          '.ant-select-item-option[title="BIDV - Ngân hàng TMCP Đầu tư và Phát triển Việt Nam"]',
        ),
      ).not.toBeNull();
      fireEvent.click(option);
      fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '0123456789' } });
      fireEvent.change(screen.getByLabelText('Tên chủ tài khoản'), {
        target: { value: 'CONG TY ABC' },
      });
      fireEvent.click(saveButton('Ngân hàng'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/bank')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/bank')[0]!)).toStrictEqual({
        bin: '970436',
        accountNo: '0123456789',
        accountName: 'CONG TY ABC',
      });
      expect(callsOf(api, 'get', '/banks')).toHaveLength(1);
      expect(await screen.findByText('Đã lưu cấu hình.')).toBeInTheDocument();
    });

    it('previews the sample QR of the chosen bank and the typed account number, unsaved (TCCN 5)', async () => {
      const api = await renderLoaded();
      expect(within(card('Ngân hàng')).getByText(PREVIEW_HINT)).toBeInTheDocument();

      await chooseBank(VIETCOMBANK);
      fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '0123456789' } });

      const image = await within(card('Ngân hàng')).findByAltText('QR mẫu');
      expect(image.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
      expect(image).toHaveAttribute('width', '200');
      expect(image).toHaveAttribute('height', '200');
      expect(
        within(card('Ngân hàng')).getByText(
          'QR mẫu 10.000 ₫, nội dung QR MAU. Quét thử để kiểm tra người nhận.',
        ),
      ).toBeInTheDocument();
      expect(within(card('Ngân hàng')).queryByText(PREVIEW_HINT)).not.toBeInTheDocument();
      const previews = callsOf(api, 'get', PREVIEW_URL);
      expect(previews).toHaveLength(1);
      expect(previews[0]!.params).toStrictEqual({ bin: '970436', accountNo: '0123456789' });
      expect(previews[0]!.responseType).toBe('blob');
      expect(callsOf(api, 'put', '/settings/bank')).toHaveLength(0);
    });

    it('previews the saved bank on load', async () => {
      const api = await renderLoaded(
        settingsApi({
          'get /settings/bank': () => ({
            status: 200,
            data: { bin: '970418', bankName: 'BIDV', accountNo: 'ABC123', accountName: 'A' },
          }),
        }),
      );

      // Ô đã có giá trị hợp lệ: không chớp câu hướng dẫn trong lúc chờ tải QR mẫu.
      expect(within(card('Ngân hàng')).queryByText(PREVIEW_HINT)).not.toBeInTheDocument();
      expect(await within(card('Ngân hàng')).findByAltText('QR mẫu')).toBeInTheDocument();
      expect(callsOf(api, 'get', PREVIEW_URL).map((call) => call.params as unknown)).toEqual([
        { bin: '970418', accountNo: 'ABC123' },
      ]);
    });

    it('keeps the hint and requests nothing with only a bank or an invalid account number', async () => {
      const api = await renderLoaded();

      await chooseBank(VIETCOMBANK);
      await wait(PREVIEW_SETTLE_MS);
      expect(callsOf(api, 'get', PREVIEW_URL)).toHaveLength(0);
      expect(within(card('Ngân hàng')).getByText(PREVIEW_HINT)).toBeInTheDocument();
      expect(card('Ngân hàng').querySelector('img')).toBeNull();

      fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '0123 456' } });
      await wait(PREVIEW_SETTLE_MS);
      expect(callsOf(api, 'get', PREVIEW_URL)).toHaveLength(0);
      expect(within(card('Ngân hàng')).getByText(PREVIEW_HINT)).toBeInTheDocument();
      expect(card('Ngân hàng').querySelector('img')).toBeNull();
    });

    it('shows the error of a failed preview without an image', async () => {
      const api = await renderLoaded(
        settingsApi({ [`get ${PREVIEW_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) }),
      );

      await chooseBank(VIETCOMBANK);
      fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '0123456789' } });

      expect(
        await within(card('Ngân hàng')).findByText(ERROR_MESSAGES.INTERNAL_ERROR),
      ).toBeInTheDocument();
      expect(callsOf(api, 'get', PREVIEW_URL)).toHaveLength(1);
      expect(card('Ngân hàng').querySelector('img')).toBeNull();
    });

    it('asks to choose a bank before saving', async () => {
      const api = await renderLoaded();

      fireEvent.click(saveButton('Ngân hàng'));

      expect(await within(card('Ngân hàng')).findByText('Chọn ngân hàng.')).toBeInTheDocument();
      expect(callsOf(api, 'put', '/settings/bank')).toHaveLength(0);
    });

    it('puts a server field error on the field and reports the error', async () => {
      await renderLoaded(
        settingsApi({
          'get /settings/bank': () => ({
            status: 200,
            data: { ...BANK, bin: '970436', accountNo: '1', accountName: 'A' },
          }),
          'put /settings/bank': () => ({
            status: 400,
            data: {
              error: {
                code: ErrorCode.VALIDATION_ERROR,
                message: 'x',
                details: {
                  fields: [{ field: 'bin', message: 'Ngân hàng không có trong danh sách.' }],
                },
              },
            },
          }),
        }),
      );

      fireEvent.click(saveButton('Ngân hàng'));

      expect(
        await within(card('Ngân hàng')).findByText('Ngân hàng không có trong danh sách.'),
      ).toBeInTheDocument();
      expect(await screen.findByText(ERROR_MESSAGES.VALIDATION_ERROR)).toBeInTheDocument();
      expect(screen.queryByText('Đã lưu cấu hình.')).not.toBeInTheDocument();
    });
  });

  describe('Company card', () => {
    it('trims the fields before sending', async () => {
      const api = await renderLoaded();

      fireEvent.change(screen.getByLabelText('Tên công ty'), {
        target: { value: '  Công ty XYZ  ' },
      });
      fireEvent.click(saveButton('Công ty'));

      await waitFor(() => expect(callsOf(api, 'put', '/settings/company')).toHaveLength(1));
      expect(body(callsOf(api, 'put', '/settings/company')[0]!)).toStrictEqual({
        name: 'Công ty XYZ',
        address: COMPANY.address,
        phone: COMPANY.phone,
        zalo: COMPANY.zalo,
      });
    });

    it('uploads a PNG as FormData field "file" and previews the saved logo', async () => {
      const api = await renderLoaded();
      const file = new File([PNG_BYTES], 'logo.png', { type: 'image/png' });

      chooseLogo(file);

      await waitFor(() => expect(callsOf(api, 'post', '/settings/company/logo')).toHaveLength(1));
      const sent = callsOf(api, 'post', '/settings/company/logo')[0]!.data as FormData;
      expect(sent).toBeInstanceOf(FormData);
      expect([...sent.keys()]).toEqual(['file']);
      expect((sent.get('file') as File).name).toBe('logo.png');
      expect((sent.get('file') as File).size).toBe(PNG_BYTES.length);

      const logo = await screen.findByAltText('Logo công ty');
      expect(logo.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
      expect(callsOf(api, 'get', '/settings/company/logo')).toHaveLength(1);
      expect(callsOf(api, 'get', '/settings/company/logo')[0]!.responseType).toBe('blob');
      expect(await screen.findByText('Đã cập nhật logo.')).toBeInTheDocument();
    });

    it('previews the stored logo on load', async () => {
      const api = await renderLoaded(
        settingsApi({
          'get /settings/company': () => ({
            status: 200,
            data: { ...COMPANY, logoKey: NEW_LOGO_KEY },
          }),
        }),
      );

      expect(await screen.findByAltText('Logo công ty')).toBeInTheDocument();
      expect(callsOf(api, 'get', '/settings/company/logo')).toHaveLength(1);
    });

    it.each([
      ['a GIF', new File([new Uint8Array([0x47, 0x49, 0x46])], 'a.gif', { type: 'image/gif' })],
      ['a WebP', new File([new Uint8Array(10)], 'a.webp', { type: 'image/webp' })],
      ['a text file', new File(['hello'], 'logo.png.txt', { type: 'text/plain' })],
    ])('rejects %s without sending it', async (_name, file) => {
      const api = await renderLoaded();

      chooseLogo(file);

      expect(await screen.findByText('Logo phải là ảnh PNG hoặc JPEG.')).toBeInTheDocument();
      expect(callsOf(api, 'post', '/settings/company/logo')).toHaveLength(0);
    });

    it('rejects a file over 1 MB without sending it', async () => {
      const api = await renderLoaded();

      chooseLogo(new File([new Uint8Array(LOGO_MAX_BYTES + 1)], 'big.png', { type: 'image/png' }));

      expect(await screen.findByText('Logo tối đa 1 MB.')).toBeInTheDocument();
      expect(callsOf(api, 'post', '/settings/company/logo')).toHaveLength(0);
    });

    it.each([
      [
        'the field message of a 400',
        {
          status: 400,
          data: {
            error: {
              code: ErrorCode.VALIDATION_ERROR,
              message: 'x',
              details: { fields: [{ field: 'file', message: 'Logo phải là ảnh PNG hoặc JPEG.' }] },
            },
          },
        },
        'Logo phải là ảnh PNG hoặc JPEG.',
      ],
      [
        'the code message of a 413',
        apiError(413, ErrorCode.PAYLOAD_TOO_LARGE),
        ERROR_MESSAGES.PAYLOAD_TOO_LARGE,
      ],
    ])('shows %s when the server rejects the upload', async (_name, reply, text) => {
      await renderLoaded(settingsApi({ 'post /settings/company/logo': () => reply }));

      chooseLogo(new File([PNG_BYTES], 'logo.png', { type: 'image/png' }));

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByAltText('Logo công ty')).not.toBeInTheDocument();
    });
  });

  describe('Public key card', () => {
    it('copies the public key to the clipboard and confirms', async () => {
      const writeText = mockClipboard();
      await renderLoaded();
      const button = await within(card('Khóa công khai')).findByRole('button', {
        name: 'Sao chép',
      });

      fireEvent.click(button);

      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText).toHaveBeenCalledWith(PUBLIC_KEY);
      expect(await screen.findByText('Đã sao chép khóa công khai.')).toBeInTheDocument();
    });

    it.each([
      ['the clipboard API is missing', undefined],
      ['writing to the clipboard fails', vi.fn(() => Promise.reject(new Error('denied')))],
    ])('asks to copy by hand when %s', async (_name, writeText) => {
      if (writeText) {
        mockClipboard(writeText);
      }
      await renderLoaded();
      const button = await within(card('Khóa công khai')).findByRole('button', {
        name: 'Sao chép',
      });

      fireEvent.click(button);

      expect(
        await screen.findByText('Không sao chép được. Chọn nội dung rồi sao chép thủ công.'),
      ).toBeInTheDocument();
      expect(screen.queryByText('Đã sao chép khóa công khai.')).not.toBeInTheDocument();
    });

    it('shows an Alert in the card and no copy button when the public key fails to load', async () => {
      settingsApi({ [`get ${PUBLIC_KEY_URL}`]: () => apiError(500, ErrorCode.INTERNAL_ERROR) });
      renderApp('/settings', { me: ADMIN_ME });

      await within(card('Khóa công khai')).findByText(ERROR_MESSAGES.INTERNAL_ERROR);
      expect(card('Khóa công khai').querySelector('.ant-alert-error')).not.toBeNull();
      expect(
        within(card('Khóa công khai')).queryByRole('button', { name: 'Sao chép' }),
      ).not.toBeInTheDocument();
      expect(within(card('Khóa công khai')).queryByLabelText('Khóa công khai')).toBeNull();
      // Các Card khác vẫn tải bình thường.
      await screen.findByLabelText('Tên công ty');
    });
  });

  it('blocks STAFF with a 403 page and calls no settings API', async () => {
    const api = mockApi(() => ({ status: 404, data: {} }));
    renderApp('/settings', { me: STAFF_ME });

    expect(screen.getByText('Bạn không có quyền với dữ liệu này.')).toBeInTheDocument();
    expect(screen.queryByText('Công ty', { selector: '.ant-card-head-title' })).toBeNull();
    // Chờ một nhịp để request (nếu có) kịp đi tới adapter.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls.filter((call) => /^\/(settings|banks)/.test(call.url ?? ''))).toEqual([]);
  });
});
