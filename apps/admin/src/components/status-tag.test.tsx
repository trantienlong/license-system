import { CustomerStatus } from '@license-system/shared';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DaysLeftTag } from './days-left-tag';
import { StatusTag } from './status-tag';

const WARN_DAYS = 2;

/** Bảng màu của Design Notes: status, daysLeft, màu antd, nhãn StatusTag, nhãn DaysLeftTag. */
const COLOR_TABLE: ReadonlyArray<[CustomerStatus, number | null, string, string, string]> = [
  ['EXPIRED', -3, 'red', 'Hết hạn', 'Quá hạn 3 ngày'],
  ['LOCKED', 30, 'red', 'Bị khóa', 'Còn 30 ngày'],
  ['EXPIRING_SOON', 2, 'orange', 'Sắp hết hạn', 'Còn 2 ngày'],
  ['EXPIRING_SOON', 0, 'orange', 'Sắp hết hạn', 'Hết hạn hôm nay'],
  ['ACTIVE', 2, 'orange', 'Đang hoạt động', 'Còn 2 ngày'],
  ['ACTIVE', 1, 'orange', 'Đang hoạt động', 'Còn 1 ngày'],
  ['ACTIVE', 3, 'gold', 'Đang hoạt động', 'Còn 3 ngày'],
  ['ACTIVE', 7, 'gold', 'Đang hoạt động', 'Còn 7 ngày'],
  ['ACTIVE', 8, 'green', 'Đang hoạt động', 'Còn 8 ngày'],
  ['TRIAL', 10, 'blue', 'Dùng thử', 'Còn 10 ngày'],
  ['PENDING_PAYMENT', null, 'default', 'Chờ thanh toán', 'Chưa kích hoạt'],
  ['DELETED', 15, 'default', 'Đã xóa', 'Còn 15 ngày'],
];

function tags(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.ant-tag'));
}

describe.each(COLOR_TABLE)(
  'status %s, daysLeft %s (warnDays 2)',
  (status, daysLeft, color, statusLabel, daysLeftLabel) => {
    it(`StatusTag is ${color} "${statusLabel}"`, () => {
      const { container } = render(
        <StatusTag status={status} daysLeft={daysLeft} warnDays={WARN_DAYS} />,
      );

      const [tag, ...rest] = tags(container);
      expect(rest).toHaveLength(0);
      expect(tag).toHaveClass(`ant-tag-${color}`);
      expect(tag).toHaveTextContent(statusLabel);
    });

    it(`DaysLeftTag is ${color} "${daysLeftLabel}"`, () => {
      const { container } = render(
        <DaysLeftTag status={status} daysLeft={daysLeft} warnDays={WARN_DAYS} />,
      );

      const [tag, ...rest] = tags(container);
      expect(rest).toHaveLength(0);
      expect(tag).toHaveClass(`ant-tag-${color}`);
      expect(tag).toHaveTextContent(daysLeftLabel);
    });
  },
);

describe('StatusTag for a trial customer', () => {
  it('adds a blue "Dùng thử" tag when EXPIRING_SOON and isTrial', () => {
    const { container } = render(
      <StatusTag status="EXPIRING_SOON" daysLeft={1} warnDays={WARN_DAYS} isTrial />,
    );

    const [first, second, ...rest] = tags(container);
    expect(rest).toHaveLength(0);
    expect(first).toHaveClass('ant-tag-orange');
    expect(first).toHaveTextContent('Sắp hết hạn');
    expect(second).toHaveClass('ant-tag-blue');
    expect(second).toHaveTextContent('Dùng thử');
  });

  it.each(['ACTIVE', 'TRIAL', 'EXPIRED'] as const)(
    'shows a single tag for %s even when isTrial',
    (status) => {
      const { container } = render(
        <StatusTag status={status} daysLeft={5} warnDays={WARN_DAYS} isTrial />,
      );

      expect(tags(container)).toHaveLength(1);
    },
  );
});

describe('warnDays', () => {
  it('moves the orange threshold for ACTIVE customers', () => {
    const { container } = render(<DaysLeftTag status="ACTIVE" daysLeft={5} warnDays={5} />);

    expect(tags(container)[0]).toHaveClass('ant-tag-orange');
  });
});

describe('DaysLeftTag labels outside the color table', () => {
  it.each([
    ['EXPIRED', 0, 'Hết hạn'],
    ['EXPIRED', -1, 'Quá hạn 1 ngày'],
    ['LOCKED', -4, 'Quá hạn 4 ngày'],
    ['TRIAL', 0, 'Hết hạn hôm nay'],
  ] as const)('%s with daysLeft %d reads "%s"', (status, daysLeft, label) => {
    const { container } = render(
      <DaysLeftTag status={status} daysLeft={daysLeft} warnDays={WARN_DAYS} />,
    );

    expect(tags(container)[0]).toHaveTextContent(label);
  });
});
