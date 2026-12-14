import { describe, expect, it } from 'vitest';
import {
  ANNOUNCEMENT_CONTENT_MAX_MESSAGE,
  ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE,
  ANNOUNCEMENT_ENDS_AT_MESSAGE,
  ANNOUNCEMENT_LEVEL_LABELS,
  ANNOUNCEMENT_LEVEL_MESSAGE,
  ANNOUNCEMENT_PLAN_INVALID_MESSAGE,
  ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE,
  ANNOUNCEMENT_STARTS_AT_MESSAGE,
  ANNOUNCEMENT_TARGET_LABELS,
  ANNOUNCEMENT_TARGET_MESSAGE,
  ANNOUNCEMENT_TIME_ORDER_MESSAGE,
  ANNOUNCEMENT_TITLE_MAX_MESSAGE,
  ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE,
  AnnouncementLevel,
  AnnouncementTarget,
  announcementCreateSchema,
  announcementUpdateSchema,
} from '../index';

const G1 = '6f1c0000-0000-4000-8000-000000000001';
const START = '2026-12-12T01:00:00.000Z';
const END = '2026-12-20T01:00:00.000Z';

const CREATE = { title: 'Bảo trì', content: 'Tối nay bảo trì.', level: 'INFO', target: 'ALL' };

function messages(result: { error?: { issues: { message: string }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.message);
}

function fields(result: { error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('announcementCreateSchema (TCCN 1)', () => {
  it('trims title and content, defaults isActive and drops unknown keys', () => {
    expect(
      announcementCreateSchema.parse({
        ...CREATE,
        title: '  Bảo trì  ',
        content: '\n  Dòng 1\nDòng 2\n\n  Dòng 4  \n',
        createdById: G1,
        deletedAt: null,
      }),
    ).toEqual({
      title: 'Bảo trì',
      content: 'Dòng 1\nDòng 2\n\n  Dòng 4',
      level: 'INFO',
      target: 'ALL',
      isActive: true,
    });
  });

  it('keeps every field of a full PLAN announcement and lower-cases the plan id', () => {
    expect(
      announcementCreateSchema.parse({
        ...CREATE,
        level: 'WARNING',
        target: 'PLAN',
        planId: G1.toUpperCase(),
        startsAt: START,
        endsAt: '2026-12-20T08:00:00+07:00',
        isActive: false,
      }),
    ).toEqual({
      title: 'Bảo trì',
      content: 'Tối nay bảo trì.',
      level: 'WARNING',
      target: 'PLAN',
      planId: G1,
      startsAt: START,
      endsAt: '2026-12-20T08:00:00+07:00',
      isActive: false,
    });
  });

  it('accepts null times (start at creation, no end) and a null planId for ALL / OWNER', () => {
    for (const target of ['ALL', 'OWNER']) {
      expect(
        announcementCreateSchema.safeParse({
          ...CREATE,
          target,
          planId: null,
          startsAt: null,
          endsAt: null,
        }).success,
      ).toBe(true);
    }
  });

  it.each([
    ['', ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE],
    ['   ', ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE],
    [undefined, ANNOUNCEMENT_TITLE_REQUIRED_MESSAGE],
    ['a'.repeat(201), ANNOUNCEMENT_TITLE_MAX_MESSAGE],
  ])('rejects the title %p', (title, message) => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, title });
    expect(fields(result)).toEqual(['title']);
    expect(messages(result)).toEqual([message]);
  });

  it('accepts a title of exactly 200 characters after trimming', () => {
    expect(
      announcementCreateSchema.safeParse({ ...CREATE, title: ` ${'a'.repeat(200)} ` }).success,
    ).toBe(true);
  });

  it.each([
    ['', ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE],
    ['\n \n', ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE],
    [undefined, ANNOUNCEMENT_CONTENT_REQUIRED_MESSAGE],
    ['a'.repeat(5001), ANNOUNCEMENT_CONTENT_MAX_MESSAGE],
  ])('rejects the content %p', (content, message) => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, content });
    expect(fields(result)).toEqual(['content']);
    expect(messages(result)).toEqual([message]);
  });

  it('keeps line breaks inside the content', () => {
    const content = 'Dòng 1\r\nDòng 2\n\nDòng 4';
    expect(announcementCreateSchema.parse({ ...CREATE, content }).content).toBe(content);
  });

  it.each([
    ['level', undefined, ANNOUNCEMENT_LEVEL_MESSAGE],
    ['level', 'ERROR', ANNOUNCEMENT_LEVEL_MESSAGE],
    ['level', 'info', ANNOUNCEMENT_LEVEL_MESSAGE],
    ['target', undefined, ANNOUNCEMENT_TARGET_MESSAGE],
    ['target', 'STAFF', ANNOUNCEMENT_TARGET_MESSAGE],
  ])('rejects %s = %p', (key, value, message) => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, [key]: value });
    expect(fields(result)).toEqual([key]);
    expect(messages(result)).toEqual([message]);
  });

  it.each([undefined, null])('requires a planId for PLAN (planId = %p)', (planId) => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, target: 'PLAN', planId });
    expect(fields(result)).toEqual(['planId']);
    expect(messages(result)).toEqual([ANNOUNCEMENT_PLAN_REQUIRED_MESSAGE]);
  });

  it('rejects a planId that is not a UUID', () => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, target: 'ALL', planId: 'abc' });
    expect(fields(result)).toEqual(['planId']);
    expect(messages(result)).toEqual([ANNOUNCEMENT_PLAN_INVALID_MESSAGE]);
  });

  it.each([
    ['equal to', START],
    ['before', '2026-12-12T00:59:59.999Z'],
    ['equal in another offset', '2026-12-12T08:00:00+07:00'],
  ])('rejects an end %s the start', (_name, endsAt) => {
    const result = announcementCreateSchema.safeParse({ ...CREATE, startsAt: START, endsAt });
    expect(fields(result)).toEqual(['endsAt']);
    expect(messages(result)).toEqual([ANNOUNCEMENT_TIME_ORDER_MESSAGE]);
  });

  it('accepts an end one millisecond after the start', () => {
    expect(
      announcementCreateSchema.safeParse({
        ...CREATE,
        startsAt: START,
        endsAt: '2026-12-12T01:00:00.001Z',
      }).success,
    ).toBe(true);
  });

  it.each([
    '2026-12-12T01:00:00',
    '2026-12-12',
    '12/12/2026 08:00',
    'abc',
    1_765_501_200_000,
    // Năm nhỏ hơn 1000 (Story 7.2): adapter-pg sinh năm âm, PostgreSQL báo lỗi (500).
    '0000-01-01T00:00:00Z',
    '0999-12-31T23:59:59+07:00',
  ])('rejects the time %p (ISO with a time zone only, year from 1000)', (value) => {
    const start = announcementCreateSchema.safeParse({ ...CREATE, startsAt: value });
    expect(fields(start)).toEqual(['startsAt']);
    expect(messages(start)).toEqual([ANNOUNCEMENT_STARTS_AT_MESSAGE]);
    const end = announcementCreateSchema.safeParse({ ...CREATE, endsAt: value });
    expect(fields(end)).toEqual(['endsAt']);
    expect(messages(end)).toEqual([ANNOUNCEMENT_ENDS_AT_MESSAGE]);
  });
});

describe('announcementUpdateSchema', () => {
  it('accepts an empty PATCH without filling defaults', () => {
    expect(announcementUpdateSchema.parse({})).toEqual({});
  });

  it('keeps only the fields sent, trimmed, and drops unknown keys', () => {
    expect(
      announcementUpdateSchema.parse({
        content: ' Dòng 1\nDòng 2 ',
        isActive: false,
        createdById: G1,
      }),
    ).toEqual({ content: 'Dòng 1\nDòng 2', isActive: false });
  });

  it('rejects startsAt: null but accepts endsAt: null and planId: null', () => {
    const start = announcementUpdateSchema.safeParse({ startsAt: null });
    expect(fields(start)).toEqual(['startsAt']);
    expect(messages(start)).toEqual([ANNOUNCEMENT_STARTS_AT_MESSAGE]);
    expect(announcementUpdateSchema.parse({ endsAt: null, planId: null })).toEqual({
      endsAt: null,
      planId: null,
    });
  });

  it('accepts PLAN without planId (the server checks the merged announcement)', () => {
    expect(announcementUpdateSchema.parse({ target: 'PLAN' })).toEqual({ target: 'PLAN' });
  });

  it('checks the time order only when both times are sent', () => {
    const result = announcementUpdateSchema.safeParse({ startsAt: END, endsAt: START });
    expect(fields(result)).toEqual(['endsAt']);
    expect(messages(result)).toEqual([ANNOUNCEMENT_TIME_ORDER_MESSAGE]);
    expect(announcementUpdateSchema.safeParse({ endsAt: START }).success).toBe(true);
  });

  it.each([
    ['title', ''],
    ['content', ' '],
    ['level', 'ERROR'],
    ['target', 'X'],
    ['isActive', 'yes'],
  ])('rejects %s = %p', (key, value) => {
    expect(fields(announcementUpdateSchema.safeParse({ [key]: value }))).toEqual([key]);
  });
});

describe('labels', () => {
  it('names every level and target in Vietnamese', () => {
    expect(ANNOUNCEMENT_LEVEL_LABELS).toEqual({ INFO: 'Thông tin', WARNING: 'Cảnh báo' });
    expect(ANNOUNCEMENT_TARGET_LABELS).toEqual({
      ALL: 'Tất cả khách',
      PLAN: 'Theo gói',
      OWNER: 'Khách của tôi',
    });
    expect(Object.keys(ANNOUNCEMENT_LEVEL_LABELS)).toEqual(Object.values(AnnouncementLevel));
    expect(Object.keys(ANNOUNCEMENT_TARGET_LABELS)).toEqual(Object.values(AnnouncementTarget));
    expect(Object.isFrozen(ANNOUNCEMENT_LEVEL_LABELS)).toBe(true);
    expect(Object.isFrozen(ANNOUNCEMENT_TARGET_LABELS)).toBe(true);
  });
});
