import { render, screen } from '@testing-library/react';
import { DatePicker } from 'antd';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../app-providers';
import { DateTimeText } from './date-time-text';

describe('DateTimeText', () => {
  it('runs with the process time zone set to UTC', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
  });

  it('shows 2026-12-03T17:00:00Z as 04/12/2026 00:00 (Vietnam time)', () => {
    render(<DateTimeText value="2026-12-03T17:00:00Z" />);

    expect(screen.getByText('04/12/2026 00:00')).toBeInTheDocument();
  });

  it('accepts a Date', () => {
    render(<DateTimeText value={new Date('2026-12-03T16:59:00Z')} />);

    expect(screen.getByText('03/12/2026 23:59')).toBeInTheDocument();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['an empty string', ''],
    ['an invalid date', 'không phải ngày'],
  ])('shows — for %s', (_name, value) => {
    const { container } = render(<DateTimeText value={value} />);

    expect(container.textContent).toBe('—');
  });
});

describe('AppProviders', () => {
  it('renders antd components in Vietnamese', () => {
    render(
      <AppProviders>
        <DatePicker />
      </AppProviders>,
    );

    expect(screen.getByPlaceholderText('Chọn thời điểm')).toBeInTheDocument();
  });
});
