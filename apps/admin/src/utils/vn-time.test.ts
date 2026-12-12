import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import {
  VN_TZ,
  formatRelativeTime,
  formatVnDate,
  formatVnDateTime,
  vnDateString,
  vnDay,
  vnWallClock,
  vnWallClockToIso,
} from './vn-time';

describe('vn-time', () => {
  it('runs with the process time zone set to UTC', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
  });

  it.each([
    ['2026-12-03T17:00:00Z', '04/12/2026 00:00'],
    ['2026-12-03T16:59:59Z', '03/12/2026 23:59'],
    ['2026-12-31T17:30:00.000Z', '01/01/2027 00:30'],
    ['2026-06-01T01:05:00+07:00', '01/06/2026 01:05'],
  ])('formats %s in Vietnam time as %s', (value, expected) => {
    expect(formatVnDateTime(value)).toBe(expected);
  });

  it('formats a Date in Vietnam time', () => {
    expect(formatVnDateTime(new Date(Date.UTC(2026, 11, 3, 17, 0, 0)))).toBe('04/12/2026 00:00');
  });

  it.each([
    ['2026-12-03T17:00:00Z', '04/12/2026'],
    ['2026-12-03T16:59:59Z', '03/12/2026'],
    ['2027-01-03T16:59:59.000Z', '03/01/2027'],
    ['2026-12-31T17:30:00.000Z', '01/01/2027'],
  ])('formats the Vietnam day of %s as %s', (value, expected) => {
    expect(formatVnDate(value)).toBe(expected);
  });

  it('formats the Vietnam day of a Date', () => {
    expect(formatVnDate(new Date(Date.UTC(2026, 11, 31, 17, 0, 0)))).toBe('01/01/2027');
  });

  it.each([
    ['2026-11-30T17:00:00.000Z', '2026-12-01'],
    ['2026-12-31T16:59:59.000Z', '2026-12-31'],
    ['2026-12-31T17:00:00.000Z', '2027-01-01'],
  ])('gives the Vietnam day of %s as %s, as a string and as a picker day', (value, expected) => {
    expect(vnDateString(value)).toBe(expected);
    const day = vnDay(value);
    expect(day.format('YYYY-MM-DD')).toBe(expected);
    expect(day.format('HH:mm')).toBe('00:00');
  });

  it.each([
    ['2026-12-12T01:00:00.000Z', '12/12/2026 08:00'],
    ['2026-12-12T16:59:59.999Z', '12/12/2026 23:59'],
    ['2026-12-12T17:00:00.000Z', '13/12/2026 00:00'],
    ['2026-12-12T08:00:00+07:00', '12/12/2026 08:00'],
  ])('gives the Vietnam wall clock of %s as %s in machine time, and back', (value, expected) => {
    const day = vnWallClock(value);
    expect(day.format('DD/MM/YYYY HH:mm')).toBe(expected);
    expect(vnWallClockToIso(day)).toBe(new Date(value).toISOString());
  });

  it('keeps seconds and milliseconds through the round trip', () => {
    const iso = '2026-12-12T01:02:03.456Z';
    expect(vnWallClock(iso).format('HH:mm:ss.SSS')).toBe('08:02:03.456');
    expect(vnWallClockToIso(vnWallClock(iso))).toBe(iso);
    expect(vnWallClockToIso(vnWallClock(new Date(iso)))).toBe(iso);
  });

  it('reads a picker value at 08:00 on 12/12/2026 as 01:00 UTC', () => {
    expect(vnWallClockToIso(dayjs('2026-12-12T08:00'))).toBe('2026-12-12T01:00:00.000Z');
  });

  it('sets Asia/Ho_Chi_Minh as the default zone and Vietnamese as the dayjs locale', () => {
    expect(VN_TZ).toBe('Asia/Ho_Chi_Minh');
    expect(dayjs.tz('2026-12-04 00:00').toISOString()).toBe('2026-12-03T17:00:00.000Z');
    expect(dayjs.locale()).toBe('vi');
  });

  it.each([
    ['2026-12-15T04:55:00Z', '5 phút trước'],
    ['2026-12-15T04:59:30Z', 'vài giây trước'],
    ['2026-12-15T03:00:00Z', '2 giờ trước'],
    ['2026-12-12T05:00:00Z', '3 ngày trước'],
  ])('formats %s relative to 05:00 UTC as "%s"', (value, expected) => {
    expect(formatRelativeTime(value, '2026-12-15T05:00:00Z')).toBe(expected);
  });

  it('formats relative to now by default', () => {
    expect(formatRelativeTime(new Date(Date.now() - 5 * 60_000))).toBe('5 phút trước');
  });
});
