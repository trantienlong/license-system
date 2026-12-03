import { resolveTestDatabaseUrl } from './test-db-url';

const DEV_URL = 'postgresql://license:license@localhost:5432/license';
const TEST_URL = 'postgresql://license:license@localhost:5433/license_test';

describe('resolveTestDatabaseUrl', () => {
  it('returns TEST_DATABASE_URL when it points to a separate DB', () => {
    expect(resolveTestDatabaseUrl({ DATABASE_URL: DEV_URL, TEST_DATABASE_URL: TEST_URL })).toBe(
      TEST_URL,
    );
  });

  it('accepts TEST_DATABASE_URL when DATABASE_URL is unset', () => {
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL })).toBe(TEST_URL);
  });

  it.each([{}, { TEST_DATABASE_URL: '' }, { TEST_DATABASE_URL: '   ' }])(
    'throws naming the variable and the fix when TEST_DATABASE_URL is missing (%p)',
    (env) => {
      expect(() => resolveTestDatabaseUrl({ DATABASE_URL: DEV_URL, ...env })).toThrow(
        /TEST_DATABASE_URL[\s\S]*Cách sửa[\s\S]*\.env\.example/,
      );
    },
  );

  it('throws when TEST_DATABASE_URL equals DATABASE_URL', () => {
    expect(() =>
      resolveTestDatabaseUrl({ DATABASE_URL: DEV_URL, TEST_DATABASE_URL: DEV_URL }),
    ).toThrow(/trỏ cùng DB với DATABASE_URL/);
  });

  it('throws when both URLs reach the same DB written differently', () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL: 'postgresql://license:license@localhost/license',
        TEST_DATABASE_URL: 'postgresql://other:secret@127.0.0.1:5432/license?schema=public',
      }),
    ).toThrow(/trỏ cùng DB với DATABASE_URL/);
  });
});
