import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultDateRange, type DateRangeValue } from '../utils/date-range-presets';
import { DateRangeFilter } from './date-range-filter';

/** Giữ giá trị như một trang thật và ghi lại mọi lần `onChange`. */
function Harness({ onChange }: { onChange: (value: DateRangeValue) => void }) {
  const [value, setValue] = useState(() => defaultDateRange());
  return (
    <DateRangeFilter
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

/** Gõ khoảng ngày `DD/MM/YYYY` vào RangePicker "Từ ngày" – "Đến ngày". */
async function pickRange(from: string, to: string) {
  const fromInput = screen.getByPlaceholderText('Từ ngày');
  fireEvent.mouseDown(fromInput);
  fireEvent.focus(fromInput);
  fireEvent.change(fromInput, { target: { value: from } });
  fireEvent.keyDown(fromInput, { key: 'Enter', code: 'Enter' });
  // Enter ở ô "Từ ngày" chuyển con trỏ sang ô "Đến ngày".
  const toInput = screen.getByPlaceholderText('Đến ngày');
  await waitFor(() => expect(toInput).toHaveFocus());
  fireEvent.change(toInput, { target: { value: to } });
  fireEvent.keyDown(toInput, { key: 'Enter', code: 'Enter' });
}

function inputValues(): [string, string] {
  return [
    (screen.getByPlaceholderText('Từ ngày') as HTMLInputElement).value,
    (screen.getByPlaceholderText('Đến ngày') as HTMLInputElement).value,
  ];
}

describe('DateRangeFilter', () => {
  beforeEach(() => {
    // Máy test chạy ở UTC: 17:30 ngày 09/12 UTC là 00:30 ngày 10/12/2026 giờ VN.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-09T17:30:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on "Tháng này" with the six presets of FR-107', () => {
    render(<Harness onChange={() => {}} />);

    const group = screen.getByLabelText('Khoảng thời gian');
    expect(
      [...group.querySelectorAll('.ant-segmented-item-label')].map((item) => item.textContent),
    ).toEqual(['Hôm nay', '7 ngày', 'Tháng này', 'Tháng trước', 'Năm nay', 'Tùy chọn']);
    expect(group.querySelector('.ant-segmented-item-selected')).toHaveTextContent('Tháng này');
    expect(inputValues()).toEqual(['01/12/2026', '10/12/2026']);
  });

  it('fills the VN range of each preset, keeps it on "Tùy chọn" and takes a typed range (TCCN 5)', async () => {
    const onChange = vi.fn<(value: DateRangeValue) => void>();
    render(<Harness onChange={onChange} />);
    const last = () => onChange.mock.calls[onChange.mock.calls.length - 1]![0];

    fireEvent.click(screen.getByText('Hôm nay'));
    expect(last()).toEqual({ preset: 'today', from: '2026-12-10', to: '2026-12-10' });
    expect(inputValues()).toEqual(['10/12/2026', '10/12/2026']);

    fireEvent.click(screen.getByText('7 ngày'));
    expect(last()).toEqual({ preset: 'last7Days', from: '2026-12-04', to: '2026-12-10' });

    fireEvent.click(screen.getByText('Tháng này'));
    expect(last()).toEqual({ preset: 'thisMonth', from: '2026-12-01', to: '2026-12-10' });

    fireEvent.click(screen.getByText('Tháng trước'));
    expect(last()).toEqual({ preset: 'lastMonth', from: '2026-11-01', to: '2026-11-30' });

    fireEvent.click(screen.getByText('Năm nay'));
    expect(last()).toEqual({ preset: 'thisYear', from: '2026-01-01', to: '2026-12-10' });

    // "Tùy chọn" giữ khoảng đang có.
    fireEvent.click(screen.getByText('Tùy chọn'));
    expect(last()).toEqual({ preset: 'custom', from: '2026-01-01', to: '2026-12-10' });

    await pickRange('05/12/2026', '08/12/2026');
    await waitFor(() =>
      expect(last()).toEqual({ preset: 'custom', from: '2026-12-05', to: '2026-12-08' }),
    );
    expect(inputValues()).toEqual(['05/12/2026', '08/12/2026']);
  });

  it('switches to "Tùy chọn" when the range is edited', async () => {
    const onChange = vi.fn<(value: DateRangeValue) => void>();
    render(<Harness onChange={onChange} />);

    await pickRange('02/12/2026', '03/12/2026');

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({
        preset: 'custom',
        from: '2026-12-02',
        to: '2026-12-03',
      }),
    );
    expect(
      screen.getByLabelText('Khoảng thời gian').querySelector('.ant-segmented-item-selected'),
    ).toHaveTextContent('Tùy chọn');
  });
});
