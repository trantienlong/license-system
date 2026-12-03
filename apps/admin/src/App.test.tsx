import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App', () => {
  it('renders the Vietnamese placeholder page', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 2, name: 'Quản trị license' })).toBeInTheDocument();
    expect(screen.getByText('Trang quản trị đang được xây dựng.')).toBeInTheDocument();
  });
});
