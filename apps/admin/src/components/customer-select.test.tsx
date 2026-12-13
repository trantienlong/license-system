import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app-providers';
import { mockApi, type FakeApi } from '../test-utils';
import { CustomerSelect } from './customer-select';

const MOT = {
  id: '66666666-6666-4666-8666-666666666661',
  code: 'KH000001',
  fullName: 'Nguyễn Văn Một',
};
const HAI = {
  id: '66666666-6666-4666-8666-666666666662',
  code: 'KH000002',
  fullName: 'Trần Thị Hai',
};
const BA = { id: '66666666-6666-4666-8666-666666666663', code: 'KH000003', fullName: 'Lê Văn Ba' };
const ALL = [MOT, HAI, BA];

/** `GET /customers?q=`: khách có họ tên chứa `q` (không phân biệt hoa thường). */
function customersApi(): FakeApi {
  return mockApi((config) => {
    if (config.method !== 'get' || config.url !== '/customers') {
      return { status: 404, data: {} };
    }
    const q = ((config.params as { q?: string }).q ?? '').toLowerCase();
    const items = ALL.filter((customer) => customer.fullName.toLowerCase().includes(q));
    return { status: 200, data: { items, total: items.length, page: 1, pageSize: 20, counts: {} } };
  });
}

/** Ô chọn khách với giá trị giữ trong state, ghi lại mỗi lần `onChange`. */
function renderSelect(onChange = vi.fn()) {
  function Harness() {
    const [value, setValue] = useState<string>();
    return (
      <CustomerSelect
        value={value}
        onChange={(customerId) => {
          onChange(customerId);
          setValue(customerId);
        }}
      />
    );
  }
  render(
    <AppProviders>
      <Harness />
    </AppProviders>,
  );
  return onChange;
}

/** Tham số của các lượt tìm khách, theo thứ tự. */
function searches(api: FakeApi): Record<string, unknown>[] {
  return api.callsTo('/customers').map((call: InternalAxiosRequestConfig) => {
    const params = call.params as Record<string, unknown>;
    return { q: params.q, pageSize: params.pageSize };
  });
}

/** Nhãn của khách đang chọn trong ô (null khi chưa chọn). */
function selectedTitle(): string | null {
  return document.querySelector('.ant-select-content')?.getAttribute('title') ?? null;
}

/** Nhãn của các mục đang hiện trong danh sách thả xuống. */
function optionTitles(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.ant-select-item-option')].map(
    (option) => option.getAttribute('title') ?? '',
  );
}

function clickOption(title: string) {
  const option = document.querySelector<HTMLElement>(`.ant-select-item-option[title="${title}"]`);
  if (!option) {
    throw new Error(`Không thấy mục ${title}`);
  }
  fireEvent.click(option);
}

describe('CustomerSelect', () => {
  it('lists the first 20 customers in scope as "<code> · <name>"', async () => {
    const api = customersApi();
    renderSelect();

    fireEvent.mouseDown(screen.getByLabelText('Khách'));

    await waitFor(() =>
      expect(optionTitles()).toEqual([
        'KH000001 · Nguyễn Văn Một',
        'KH000002 · Trần Thị Hai',
        'KH000003 · Lê Văn Ba',
      ]),
    );
    expect(searches(api)).toEqual([{ q: undefined, pageSize: 20 }]);
  });

  it('searches on the server once the typing stops for 300 ms', async () => {
    const api = customersApi();
    renderSelect();
    await waitFor(() => expect(searches(api)).toHaveLength(1));
    const input = screen.getByLabelText('Khách');
    fireEvent.mouseDown(input);

    fireEvent.change(input, { target: { value: 'h' } });
    fireEvent.change(input, { target: { value: 'ha' } });
    fireEvent.change(input, { target: { value: 'hai' } });

    await waitFor(() => expect(optionTitles()).toEqual(['KH000002 · Trần Thị Hai']));
    // Ba lần gõ liền nhau chỉ gửi một lượt tìm, với từ khóa cuối.
    expect(searches(api)).toEqual([
      { q: undefined, pageSize: 20 },
      { q: 'hai', pageSize: 20 },
    ]);
  });

  it('keeps the label of the chosen customer when the list changes, and clears', async () => {
    const api = customersApi();
    const onChange = renderSelect();
    const input = screen.getByLabelText('Khách');
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: 'hai' } });
    await waitFor(() => expect(optionTitles()).toEqual(['KH000002 · Trần Thị Hai']));

    clickOption('KH000002 · Trần Thị Hai');

    expect(onChange).toHaveBeenLastCalledWith(HAI.id);
    await waitFor(() => expect(selectedTitle()).toBe('KH000002 · Trần Thị Hai'));

    // Tìm khách khác: Hai không có trong kết quả mà nhãn vẫn đúng.
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: 'ba' } });
    await waitFor(() => expect(searches(api).at(-1)).toEqual({ q: 'ba', pageSize: 20 }));
    await waitFor(() =>
      expect(optionTitles()).toEqual(['KH000002 · Trần Thị Hai', 'KH000003 · Lê Văn Ba']),
    );
    expect(selectedTitle()).toBe('KH000002 · Trần Thị Hai');
    // Đóng danh sách: ô vẫn hiện nhãn của Hai.
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(selectedTitle()).toBe('KH000002 · Trần Thị Hai'));

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(undefined));
    await waitFor(() => expect(selectedTitle()).toBeNull());
  });
});
