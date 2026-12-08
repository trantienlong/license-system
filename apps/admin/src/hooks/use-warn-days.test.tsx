import { ErrorCode, type PublicSettings } from '@license-system/shared';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../app-providers';
import { apiError, mockApi, type FakeReply } from '../test-utils';
import { useWarnDays } from './use-warn-days';

const PUBLIC: PublicSettings = {
  company: { name: 'Công ty ABC', address: '', phone: '', zalo: '', logoKey: null },
  license: { warnDays: 5 },
};

function wrapper({ children }: { children: ReactNode }) {
  return <AppProviders>{children}</AppProviders>;
}

describe('useWarnDays', () => {
  it('returns 2 before the public settings load, then their warnDays', async () => {
    let reply: (value: FakeReply) => void = () => undefined;
    const api = mockApi(
      () =>
        new Promise<FakeReply>((resolve) => {
          reply = resolve;
        }),
    );

    const { result } = renderHook(() => useWarnDays(), { wrapper });

    expect(result.current).toBe(2);
    await waitFor(() => expect(api.callsTo('/settings/public')).toHaveLength(1));
    reply({ status: 200, data: PUBLIC });
    await waitFor(() => expect(result.current).toBe(5));
  });

  it('keeps 2 when the request fails', async () => {
    const api = mockApi(() => apiError(500, ErrorCode.INTERNAL_ERROR));

    const { result } = renderHook(() => useWarnDays(), { wrapper });

    await waitFor(() => expect(api.callsTo('/settings/public')).toHaveLength(1));
    expect(result.current).toBe(2);
  });

  it('accepts 0 as a real value', async () => {
    mockApi(() => ({ status: 200, data: { ...PUBLIC, license: { warnDays: 0 } } }));

    const { result } = renderHook(() => useWarnDays(), { wrapper });

    await waitFor(() => expect(result.current).toBe(0));
  });

  it('shares one request between components', async () => {
    const api = mockApi(() => ({ status: 200, data: PUBLIC }));

    const first = renderHook(() => useWarnDays(), { wrapper });
    const second = renderHook(() => useWarnDays(), { wrapper });

    await waitFor(() => expect(first.result.current).toBe(5));
    await waitFor(() => expect(second.result.current).toBe(5));
    expect(api.callsTo('/settings/public')).toHaveLength(1);
  });
});
