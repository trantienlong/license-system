import { UUID_PATTERN, parseUuid } from './uuid';

describe('parseUuid', () => {
  it('returns the id in lower case', () => {
    expect(parseUuid('6F1C0000-0000-4000-8000-00000000000A')).toBe(
      '6f1c0000-0000-4000-8000-00000000000a',
    );
  });

  it.each([
    'khong-phai-uuid',
    '-1',
    '9'.repeat(40),
    'a'.repeat(3000),
    '',
    '6f1c0000-0000-4000-8000-00000000000a ',
    undefined,
    null,
    42,
    ['6f1c0000-0000-4000-8000-00000000000a'],
  ])('returns null for %p (route answers 404)', (raw) => {
    expect(parseUuid(raw)).toBeNull();
  });

  it('re-exports the pattern of the shared schema', () => {
    expect(UUID_PATTERN.test('6f1c0000-0000-4000-8000-00000000000a')).toBe(true);
    expect(UUID_PATTERN.test('nope')).toBe(false);
  });
});
