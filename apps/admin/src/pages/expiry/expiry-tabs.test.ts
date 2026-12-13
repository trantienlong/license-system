import { describe, expect, it } from 'vitest';
import { CALENDAR_TAB, EXPIRY_TABS, parseExpiryTab } from './expiry-tabs';

describe('expiry tabs', () => {
  it('lists the five ranges then the calendar', () => {
    expect(EXPIRY_TABS).toEqual(['today', 'warn', '7d', '30d', 'expired', CALENDAR_TAB]);
    expect(CALENDAR_TAB).toBe('calendar');
  });

  it('reads every tab of the URL', () => {
    for (const tab of EXPIRY_TABS) {
      expect(parseExpiryTab(tab)).toBe(tab);
    }
  });

  it('falls back to today for a missing or unknown tab', () => {
    expect(parseExpiryTab(null)).toBe('today');
    expect(parseExpiryTab('')).toBe('today');
    expect(parseExpiryTab('abc')).toBe('today');
    expect(parseExpiryTab('WARN')).toBe('today');
    expect(parseExpiryTab('toString')).toBe('today');
  });
});
