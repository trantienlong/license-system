import { describe, expect, it } from 'vitest';
import { diffJson, flattenJson, jsonEqual } from './json-diff';

describe('flattenJson', () => {
  it('flattens nested objects into dotted paths, keeping arrays and scalars as leaves', () => {
    expect(
      Object.fromEntries(
        flattenJson({
          username: 'an',
          smtp: { host: 'smtp.x.vn', port: 587, tls: { on: true } },
          tags: ['a', { b: 1 }],
          empty: {},
          nothing: null,
        }),
      ),
    ).toEqual({
      username: 'an',
      'smtp.host': 'smtp.x.vn',
      'smtp.port': 587,
      'smtp.tls.on': true,
      tags: ['a', { b: 1 }],
      empty: {},
      nothing: null,
    });
  });

  it('has no leaves for null, undefined or an empty root object', () => {
    expect(flattenJson(null).size).toBe(0);
    expect(flattenJson(undefined).size).toBe(0);
    expect(flattenJson({}).size).toBe(0);
  });

  it('puts a root scalar or array at the empty path', () => {
    expect(Object.fromEntries(flattenJson('x'))).toEqual({ '': 'x' });
    expect(Object.fromEntries(flattenJson([1, 2]))).toEqual({ '': [1, 2] });
  });
});

describe('jsonEqual', () => {
  it('compares deeply, ignoring key order but not array order', () => {
    expect(jsonEqual({ a: [1, { b: 2, c: 3 }] }, { a: [1, { c: 3, b: 2 }] })).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
    expect(jsonEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(jsonEqual(null, {})).toBe(false);
    expect(jsonEqual(1, '1')).toBe(false);
  });
});

describe('diffJson', () => {
  it('returns changed, removed and added fields, without unchanged ones', () => {
    expect(
      diffJson(
        { fullName: 'An', isActive: true, smtp: { host: 'a', port: 25 }, phone: '090' },
        { fullName: 'Ân', isActive: true, smtp: { host: 'a', port: 587 }, email: 'a@x.vn' },
      ),
    ).toEqual([
      { path: 'fullName', kind: 'changed', before: 'An', after: 'Ân' },
      { path: 'smtp.port', kind: 'changed', before: 25, after: 587 },
      { path: 'phone', kind: 'removed', before: '090' },
      { path: 'email', kind: 'added', after: 'a@x.vn' },
    ]);
  });

  it('lists every field as added when there is no before (creation)', () => {
    expect(diffJson(null, { username: 'admin', mustChangePassword: false })).toEqual([
      { path: 'username', kind: 'added', after: 'admin' },
      { path: 'mustChangePassword', kind: 'added', after: false },
    ]);
  });

  it('lists every field as removed when there is no after (deletion)', () => {
    expect(diffJson({ a: 1 }, null)).toEqual([{ path: 'a', kind: 'removed', before: 1 }]);
  });

  it('treats arrays as a whole and tells null from a missing field', () => {
    expect(diffJson({ tags: ['a', 'b'], x: null }, { tags: ['a', 'c'] })).toEqual([
      { path: 'tags', kind: 'changed', before: ['a', 'b'], after: ['a', 'c'] },
      { path: 'x', kind: 'removed', before: null },
    ]);
    expect(diffJson({ tags: ['a'] }, { tags: ['a'] })).toEqual([]);
  });

  it('returns nothing when both sides are equal or empty', () => {
    expect(diffJson({ a: { b: 1 } }, { a: { b: 1 } })).toEqual([]);
    expect(diffJson(null, null)).toEqual([]);
    expect(diffJson(null, {})).toEqual([]);
  });

  it('handles a nested object replaced by a scalar', () => {
    expect(diffJson({ a: { b: 1 } }, { a: 2 })).toEqual([
      { path: 'a.b', kind: 'removed', before: 1 },
      { path: 'a', kind: 'added', after: 2 },
    ]);
  });
});
