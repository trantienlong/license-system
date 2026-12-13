import {
  ERROR_MESSAGES,
  ErrorCode,
  type CustomerDetail,
  type CustomerUsage,
} from '@license-system/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  STAFF_ME,
  apiError,
  mockApi,
  renderApp,
  type FakeApi,
  type FakeHandler,
  type FakeReply,
} from '../../test-utils';

const K1: CustomerDetail = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  username: 'khach.mot',
  fullName: 'Nguyễn Văn Một',
  phone: null,
  email: null,
  plan: { id: '55555555-5555-4555-8555-555555555555', name: 'Gói 1 tháng' },
  // 03/01/2027 23:59:59 giờ VN.
  expiresAt: '2027-01-03T16:59:59.000Z',
  daysLeft: 24,
  status: 'ACTIVE',
  isTrial: false,
  maxDevices: 1,
  activeDevices: 1,
  lastLoginAt: '2026-12-09T03:00:00.000Z',
  createdAt: '2026-12-01T03:00:00.000Z',
  note: null,
  firstActivatedAt: '2026-12-03T02:00:00.000Z',
  lockedReason: null,
  lockedAt: null,
};
const DETAIL_URL = `/customers/${K1.id}`;
const USAGE_URL = `${DETAIL_URL}/usage`;

/** `days` ngày kết thúc 10/12/2026, `minutes` / `sessions` dồn vào ngày cuối. */
function usageOf(days: 30 | 90, minutes: number, sessions: number): CustomerUsage {
  const end = Date.UTC(2026, 11, 10);
  const points = Array.from({ length: days }, (_, index) => ({
    date: new Date(end - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10),
    minutes: index === days - 1 ? minutes : 0,
    sessions: index === days - 1 ? sessions : 0,
  }));
  return { days, from: points[0]!.date, to: '2026-12-10', points, minutes, sessions };
}

/** TCCN 5: 600 phút, 12 phiên trong 30 ngày; 700 phút, 14 phiên trong 90 ngày. */
const USAGE_30 = usageOf(30, 600, 12);
const USAGE_90 = usageOf(90, 700, 14);

function usageApi(usage: FakeHandler = (config) => reply(config)): FakeApi {
  return mockApi((config) => {
    switch (`${config.method} ${config.url}`) {
      case `get ${DETAIL_URL}`:
        return { status: 200, data: K1 };
      case `get ${USAGE_URL}`:
        return usage(config);
      case 'get /settings/public':
        return {
          status: 200,
          data: {
            company: { name: '', address: '', phone: '', zalo: '', logoKey: null },
            license: { warnDays: 2 },
          },
        };
      default:
        return { status: 404, data: {} };
    }
  });
}

/** Phản hồi theo `days` của request. */
function reply(config: { params?: unknown }): FakeReply {
  const { days } = config.params as { days: number };
  return { status: 200, data: days === 90 ? USAGE_90 : USAGE_30 };
}

/** Mở chi tiết khách rồi chọn tab Sử dụng. */
async function openUsageTab(api: FakeApi = usageApi()): Promise<FakeApi> {
  renderApp(DETAIL_URL, { me: STAFF_ME });
  fireEvent.click(await screen.findByRole('tab', { name: 'Sử dụng' }));
  return api;
}

/** Tiêu đề và giá trị của các thẻ tổng. */
function cards(): [string, string][] {
  return [...document.querySelectorAll<HTMLElement>('.ant-statistic')].map((card) => [
    card.querySelector('.ant-statistic-title')?.textContent ?? '',
    card.querySelector('.ant-statistic-content')?.textContent ?? '',
  ]);
}

describe('CustomerUsageTab', () => {
  it('asks for 30 days, then 90 days, with the chart, total hours and sessions (TCCN 5)', async () => {
    const api = await openUsageTab();

    await waitFor(() =>
      expect(cards()).toEqual([
        ['Tổng giờ', '10'],
        ['Số phiên', '12'],
      ]),
    );
    expect(api.callsTo(USAGE_URL).map((call) => call.params)).toEqual([{ days: 30 }]);
    expect(screen.getByText('Phút sử dụng mỗi ngày')).toBeInTheDocument();
    expect(document.querySelector('.recharts-responsive-container')).toBeInTheDocument();
    const days = screen.getByLabelText('Số ngày');
    expect(
      [...days.querySelectorAll('.ant-segmented-item-label')].map((item) => item.textContent),
    ).toEqual(['30 ngày', '90 ngày']);

    fireEvent.click(within(days).getByText('90 ngày'));

    await waitFor(() =>
      expect(cards()).toEqual([
        ['Tổng giờ', '11,7'],
        ['Số phiên', '14'],
      ]),
    );
    expect(api.callsTo(USAGE_URL).map((call) => call.params)).toEqual([{ days: 30 }, { days: 90 }]);
  });

  it('does not ask for usage until the tab is opened', async () => {
    const api = usageApi();
    renderApp(DETAIL_URL, { me: STAFF_ME });
    await screen.findByRole('heading', { name: K1.fullName });

    expect(api.callsTo(USAGE_URL)).toHaveLength(0);
  });

  it('shows a Skeleton while loading', async () => {
    let release: (() => void) | undefined;
    await openUsageTab(
      usageApi(
        (config) =>
          new Promise((resolve) => {
            release = () => resolve(reply(config));
          }),
      ),
    );

    await waitFor(() =>
      expect(document.querySelector('.ant-tabs .ant-skeleton')).toBeInTheDocument(),
    );
    expect(document.querySelector('.ant-statistic')).toBeNull();

    await waitFor(() => expect(release).toBeDefined());
    release!();
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(document.querySelector('.ant-tabs .ant-skeleton')).toBeNull();
  });

  it('shows a Skeleton instead of the 30-day numbers while 90 days load', async () => {
    let release90: (() => void) | undefined;
    await openUsageTab(
      usageApi((config) =>
        (config.params as { days: number }).days === 90
          ? new Promise((resolve) => {
              release90 = () => resolve(reply(config));
            })
          : reply(config),
      ),
    );
    await waitFor(() => expect(cards()).toContainEqual(['Tổng giờ', '10']));

    fireEvent.click(within(screen.getByLabelText('Số ngày')).getByText('90 ngày'));

    await waitFor(() =>
      expect(document.querySelector('.ant-tabs .ant-skeleton')).toBeInTheDocument(),
    );
    expect(document.querySelector('.ant-statistic')).toBeNull();

    await waitFor(() => expect(release90).toBeDefined());
    release90!();
    await waitFor(() =>
      expect(cards()).toEqual([
        ['Tổng giờ', '11,7'],
        ['Số phiên', '14'],
      ]),
    );
    expect(document.querySelector('.ant-tabs .ant-skeleton')).toBeNull();
  });

  it('shows an Alert when the API fails', async () => {
    await openUsageTab(usageApi(() => apiError(500, ErrorCode.INTERNAL_ERROR)));

    expect(await screen.findByText(ERROR_MESSAGES.INTERNAL_ERROR)).toBeInTheDocument();
    expect(document.querySelector('.ant-statistic')).toBeNull();
    expect(screen.getByLabelText('Số ngày')).toBeInTheDocument();
  });
});
