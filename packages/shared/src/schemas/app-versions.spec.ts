import { describe, expect, it } from 'vitest';
import {
  APP_VERSION_MESSAGE,
  DOWNLOAD_URL_MAX_LENGTH,
  DOWNLOAD_URL_MESSAGE,
  DOWNLOAD_URL_TOO_LONG_MESSAGE,
  RELEASED_DATE_MESSAGE,
  RELEASED_DATE_REQUIRED_MESSAGE,
  RELEASE_NOTES_MAX_LENGTH,
  appSettingsSchema,
  appVersionCreateSchema,
  appVersionNumberSchema,
  appVersionUpdateSchema,
} from '../index';

const CREATE = {
  version: '1.4.0',
  releasedDate: '2026-12-01',
  downloadUrl: 'https://example.com/app-1.4.0.dmg',
  releaseNotes: 'Sửa lỗi xuất video.',
};

/** `[đường dẫn, thông điệp]` của từng lỗi. */
function issues(
  schema: {
    safeParse(input: unknown): {
      error?: { issues: { path: PropertyKey[]; message: string }[] };
    };
  },
  input: unknown,
): [string, string][] {
  return (schema.safeParse(input).error?.issues ?? []).map((issue) => [
    issue.path.join('.'),
    issue.message,
  ]);
}

describe('appVersionNumberSchema', () => {
  it('trims then accepts a semver', () => {
    expect(appVersionNumberSchema.parse(' 1.2.0 ')).toBe('1.2.0');
    expect(appVersionNumberSchema.parse('1.2.0-beta.1')).toBe('1.2.0-beta.1');
  });

  it.each(['1.4', 'v1.2.0', 'abc', '', '9007199254740992.0.0', undefined, 120])(
    'rejects %j with the semver message',
    (input) => {
      expect(issues(appVersionNumberSchema, input)).toEqual([['', APP_VERSION_MESSAGE]]);
    },
  );
});

describe('appVersionCreateSchema', () => {
  it('accepts a full body, trimmed', () => {
    expect(
      appVersionCreateSchema.parse({
        version: ' 1.4.0 ',
        releasedDate: '2026-12-01',
        downloadUrl: ' https://example.com/app-1.4.0.dmg ',
        releaseNotes: '  Sửa lỗi xuất video.  ',
      }),
    ).toEqual(CREATE);
  });

  it('defaults the release notes to null and turns empty notes into null', () => {
    const withoutNotes: Partial<typeof CREATE> = { ...CREATE };
    delete withoutNotes.releaseNotes;
    expect(appVersionCreateSchema.parse(withoutNotes).releaseNotes).toBeNull();
    expect(appVersionCreateSchema.parse({ ...CREATE, releaseNotes: '' }).releaseNotes).toBeNull();
    expect(
      appVersionCreateSchema.parse({ ...CREATE, releaseNotes: '   ' }).releaseNotes,
    ).toBeNull();
    expect(appVersionCreateSchema.parse({ ...CREATE, releaseNotes: null }).releaseNotes).toBeNull();
  });

  it('accepts http and an uppercase scheme', () => {
    for (const url of ['http://example.com/a.dmg', 'HTTPS://example.com/a.dmg']) {
      expect(appVersionCreateSchema.parse({ ...CREATE, downloadUrl: url }).downloadUrl).toBe(url);
    }
  });

  it('drops unknown keys', () => {
    expect(appVersionCreateSchema.parse({ ...CREATE, id: 'x', createdAt: 'y' })).toEqual(CREATE);
  });

  it.each(['1.4', 'v1.2.0', 'abc'])('rejects the version %j on field version', (version) => {
    expect(issues(appVersionCreateSchema, { ...CREATE, version })).toEqual([
      ['version', APP_VERSION_MESSAGE],
    ]);
  });

  it.each([
    ['an ftp link', 'ftp://example.com/app.dmg'],
    ['a relative path', '/downloads/app.dmg'],
    ['text that is not a URL', 'tai ve o day'],
    ['a scheme without a host', 'https://'],
    ['an empty string', ''],
    ['a missing value', undefined],
  ])('rejects %s on field downloadUrl', (_label, downloadUrl) => {
    expect(issues(appVersionCreateSchema, { ...CREATE, downloadUrl })).toEqual([
      ['downloadUrl', DOWNLOAD_URL_MESSAGE],
    ]);
  });

  it(`rejects a link longer than ${DOWNLOAD_URL_MAX_LENGTH} characters with one message`, () => {
    const prefix = 'https://example.com/';
    const long = `${prefix}${'a'.repeat(DOWNLOAD_URL_MAX_LENGTH + 1 - prefix.length)}`;
    expect(long).toHaveLength(DOWNLOAD_URL_MAX_LENGTH + 1);
    expect(issues(appVersionCreateSchema, { ...CREATE, downloadUrl: long })).toEqual([
      ['downloadUrl', DOWNLOAD_URL_TOO_LONG_MESSAGE],
    ]);
    const max = long.slice(0, DOWNLOAD_URL_MAX_LENGTH);
    expect(appVersionCreateSchema.parse({ ...CREATE, downloadUrl: max }).downloadUrl).toBe(max);
  });

  it.each(['2026-02-30', '2026-13-01', '01/12/2026', ''])(
    'rejects the date %j on field releasedDate',
    (releasedDate) => {
      expect(issues(appVersionCreateSchema, { ...CREATE, releasedDate })).toEqual([
        ['releasedDate', RELEASED_DATE_MESSAGE],
      ]);
    },
  );

  it('asks for a missing release date', () => {
    const withoutDate: Partial<typeof CREATE> = { ...CREATE };
    delete withoutDate.releasedDate;
    expect(issues(appVersionCreateSchema, withoutDate)).toEqual([
      ['releasedDate', RELEASED_DATE_REQUIRED_MESSAGE],
    ]);
  });

  it(`rejects release notes longer than ${RELEASE_NOTES_MAX_LENGTH} characters`, () => {
    expect(
      issues(appVersionCreateSchema, {
        ...CREATE,
        releaseNotes: 'a'.repeat(RELEASE_NOTES_MAX_LENGTH + 1),
      }),
    ).toEqual([['releaseNotes', `Ghi chú phát hành tối đa ${RELEASE_NOTES_MAX_LENGTH} ký tự.`]]);
  });
});

describe('appVersionUpdateSchema', () => {
  it('keeps only the fields sent and drops version', () => {
    expect(appVersionUpdateSchema.parse({})).toEqual({});
    expect(
      appVersionUpdateSchema.parse({
        version: '9.9.9',
        downloadUrl: ' https://example.com/new.dmg ',
      }),
    ).toEqual({ downloadUrl: 'https://example.com/new.dmg' });
    expect(appVersionUpdateSchema.parse({ releaseNotes: '' })).toEqual({ releaseNotes: null });
    expect(appVersionUpdateSchema.parse({ releasedDate: '2026-12-02' })).toEqual({
      releasedDate: '2026-12-02',
    });
  });

  it('checks the fields sent like the create body', () => {
    expect(
      issues(appVersionUpdateSchema, {
        releasedDate: '2026-02-30',
        downloadUrl: 'ftp://example.com/a.dmg',
      }),
    ).toEqual([
      ['releasedDate', RELEASED_DATE_MESSAGE],
      ['downloadUrl', DOWNLOAD_URL_MESSAGE],
    ]);
  });
});

describe('appSettingsSchema', () => {
  it('accepts two versions or two nulls, trimmed', () => {
    expect(
      appSettingsSchema.parse({ latestVersion: ' 1.4.0 ', minSupportedVersion: '1.2.0' }),
    ).toEqual({ latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
    expect(appSettingsSchema.parse({ latestVersion: null, minSupportedVersion: null })).toEqual({
      latestVersion: null,
      minSupportedVersion: null,
    });
  });

  it('drops unknown keys', () => {
    expect(
      appSettingsSchema.parse({ latestVersion: null, minSupportedVersion: null, extra: 1 }),
    ).toEqual({ latestVersion: null, minSupportedVersion: null });
  });

  it('needs both keys', () => {
    expect(issues(appSettingsSchema, { latestVersion: '1.4.0' })).toEqual([
      ['minSupportedVersion', APP_VERSION_MESSAGE],
    ]);
    expect(issues(appSettingsSchema, {})).toEqual([
      ['latestVersion', APP_VERSION_MESSAGE],
      ['minSupportedVersion', APP_VERSION_MESSAGE],
    ]);
  });

  it('rejects a version that is not semver on its field', () => {
    expect(
      issues(appSettingsSchema, { latestVersion: '1.4.0', minSupportedVersion: 'abc' }),
    ).toEqual([['minSupportedVersion', APP_VERSION_MESSAGE]]);
    expect(issues(appSettingsSchema, { latestVersion: 'v1.4', minSupportedVersion: null })).toEqual(
      [['latestVersion', APP_VERSION_MESSAGE]],
    );
  });
});
