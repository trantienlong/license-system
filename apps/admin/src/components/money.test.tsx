import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Money } from './money';

describe('Money', () => {
  it.each([
    [1250000, '1.250.000 ₫'],
    [0, '0 ₫'],
    [-50000, '-50.000 ₫'],
  ])('renders %d as %s', (value, text) => {
    render(<Money value={value} />);

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('keeps the amount and the currency sign on one line (NBSP)', () => {
    const { container } = render(<Money value={1250000} />);

    expect(container.textContent).toBe('1.250.000 ₫');
  });
});
