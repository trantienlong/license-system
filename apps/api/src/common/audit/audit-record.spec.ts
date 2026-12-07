import { AdminRole, AuditAction, AuditEntityType } from '@license-system/shared';
import { Prisma } from '../../generated/prisma/client';
import {
  AUDIT_USER_AGENT_MAX_LENGTH,
  type AuditEntry,
  type AuditRequest,
  CIRCULAR,
  REDACTED,
  SENSITIVE_KEYS,
  buildAuditLogData,
  toAuditJson,
} from './audit-record';

const ADMIN = {
  id: '6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d',
  username: 'admin',
  fullName: 'Quản trị viên',
  role: AdminRole.ADMIN,
  mustChangePassword: false,
};

const ENTRY: AuditEntry = {
  action: AuditAction.ADMIN_PASSWORD_RESET,
  entityType: AuditEntityType.ADMIN_USER,
  entityId: ADMIN.id,
};

function fakeRequest(overrides: Partial<AuditRequest> = {}): AuditRequest {
  return {
    user: ADMIN,
    ips: ['203.0.113.7'],
    ip: '10.0.0.1',
    headers: { 'user-agent': 'Mozilla/5.0' },
    ...overrides,
  };
}

describe('toAuditJson', () => {
  it('redacts sensitive keys at every depth and keeps other keys', () => {
    const input = {
      password: 'p1',
      nested: { token: 't1', keep: 'k' },
      smtp: { host: 'smtp.x.vn', pass: 'smtp-secret' },
      items: [{ passwordHash: '$argon2id$...' }, { name: 'a' }],
      pass: 'flat-smtp-secret',
      mustChangePassword: true,
    };

    expect(toAuditJson(input)).toEqual({
      password: REDACTED,
      nested: { token: REDACTED, keep: 'k' },
      smtp: { host: 'smtp.x.vn', pass: REDACTED },
      items: [{ passwordHash: REDACTED }, { name: 'a' }],
      pass: REDACTED,
      mustChangePassword: true,
    });
  });

  it.each([...SENSITIVE_KEYS])('redacts %s whatever its value', (key) => {
    for (const value of ['x', 0, false, null, { a: 1 }, ['b']]) {
      expect(toAuditJson({ [key]: value })).toEqual({ [key]: REDACTED });
    }
  });

  it('covers every key of the plan', () => {
    expect([...SENSITIVE_KEYS].sort()).toEqual(
      [
        'password',
        'passwordHash',
        'newPassword',
        'currentPassword',
        'tempPassword',
        'token',
        'tokenHash',
        'accessToken',
        'refreshToken',
        'sessionToken',
        'pass',
        'privateKey',
      ].sort(),
    );
  });

  it('matches key names exactly (case and look-alikes are kept)', () => {
    const input = {
      mustChangePassword: false,
      Password: 'x',
      passwordChangedAt: 'y',
      tokens: 2,
      passport: 'z',
      byPass: 'w',
    };
    expect(toAuditJson(input)).toEqual(input);
  });

  it('turns Date into ISO, BigInt and Decimal into strings, and drops undefined', () => {
    const input = {
      at: new Date('2026-12-02T03:04:05.678Z'),
      invalidAt: new Date('nope'),
      id: 12345678901234567890n,
      rate: new Prisma.Decimal('12.50'),
      skipped: undefined,
      fn: () => 1,
      list: [1, undefined, () => 2, Number.NaN, Number.POSITIVE_INFINITY],
      nothing: null,
    };

    expect(toAuditJson(input)).toStrictEqual({
      at: '2026-12-02T03:04:05.678Z',
      invalidAt: null,
      id: '12345678901234567890',
      rate: '12.5',
      list: [1, null, null, null, null],
      nothing: null,
    });
  });

  it('uses toJSON of other objects, still redacting what it returns', () => {
    const value = { toJSON: () => ({ when: '2026-12-02', token: 'secret' }) };
    expect(toAuditJson({ value })).toEqual({ value: { when: '2026-12-02', token: REDACTED } });
  });

  it('does not change the input', () => {
    const at = new Date('2026-12-02T00:00:00Z');
    const input = { password: 'p', nested: { token: 't', at }, list: [{ pass: 'x' }] };
    const copy = structuredClone(input);

    const output = toAuditJson(input);

    expect(input).toEqual(copy);
    expect(input.nested.at).toBe(at);
    expect(output).not.toBe(input);
  });

  it('keeps a __proto__ key as data', () => {
    const input = JSON.parse('{"__proto__": {"token": "t"}, "a": 1}') as object;
    const output = toAuditJson(input) as Record<string, unknown>;

    expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
    expect(Object.keys(output)).toEqual(['__proto__', 'a']);
    expect(JSON.stringify(output)).toBe('{"__proto__":{"token":"[REDACTED]"},"a":1}');
  });

  it('replaces circular references, but keeps an object shared twice', () => {
    const shared = { a: 1 };
    const loop: Record<string, unknown> = { shared, again: shared };
    loop.self = loop;

    expect(toAuditJson(loop)).toEqual({ shared: { a: 1 }, again: { a: 1 }, self: CIRCULAR });
  });

  it('returns undefined for undefined and null, so the column stays NULL', () => {
    expect(toAuditJson(undefined)).toBeUndefined();
    expect(toAuditJson(null)).toBeUndefined();
  });

  it('keeps scalars and arrays at the top level', () => {
    expect(toAuditJson('x')).toBe('x');
    expect(toAuditJson(0)).toBe(0);
    expect(toAuditJson(false)).toBe(false);
    expect(toAuditJson([{ token: 't' }])).toEqual([{ token: REDACTED }]);
  });
});

describe('buildAuditLogData', () => {
  it('takes the actor, the client IP and the user agent from the request', () => {
    expect(
      buildAuditLogData(
        { ...ENTRY, customerId: 'c1', before: { a: 1 }, after: { a: 2 } },
        fakeRequest(),
      ),
    ).toStrictEqual({
      action: 'ADMIN_PASSWORD_RESET',
      entityType: 'AdminUser',
      entityId: ADMIN.id,
      customerId: 'c1',
      before: { a: 1 },
      after: { a: 2 },
      actorId: ADMIN.id,
      actorRole: 'ADMIN',
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    });
  });

  it('writes NULL for the actor, IP and user agent outside a request', () => {
    expect(buildAuditLogData({ ...ENTRY, after: { mustChangePassword: true } }, null)).toEqual({
      action: 'ADMIN_PASSWORD_RESET',
      entityType: 'AdminUser',
      entityId: ADMIN.id,
      customerId: null,
      after: { mustChangePassword: true },
      actorId: null,
      actorRole: null,
      ip: null,
      userAgent: null,
    });
  });

  it('leaves out before and after when they are missing or null', () => {
    const data = buildAuditLogData({ ...ENTRY, before: null }, null);
    expect(data).not.toHaveProperty('before');
    expect(data).not.toHaveProperty('after');
  });

  it('has no actor for a request without a signed-in user, but keeps IP and user agent', () => {
    expect(buildAuditLogData(ENTRY, fakeRequest({ user: undefined }))).toMatchObject({
      actorId: null,
      actorRole: null,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
    });
  });

  it('stores the full bare IPv6 address, not its /64 subnet and without a /128 suffix', () => {
    const ipOf = (ip: string) => buildAuditLogData(ENTRY, fakeRequest({ ips: [ip] })).ip;
    expect(ipOf('2001:db8:1:2::a')).toBe('2001:db8:1:2::a');
    expect(ipOf('2001:db8:1:2::b')).toBe('2001:db8:1:2::b');
    expect(ipOf('::1')).toBe('::1');
    expect(ipOf('203.0.113.7')).toBe('203.0.113.7');
  });

  it('falls back to req.ip and maps IPv4-mapped IPv6 to IPv4', () => {
    expect(buildAuditLogData(ENTRY, fakeRequest({ ips: [], ip: '::ffff:127.0.0.1' })).ip).toBe(
      '127.0.0.1',
    );
  });

  it('cuts the user agent to 512 characters, and stores NULL when it is missing', () => {
    const long = 'U'.repeat(AUDIT_USER_AGENT_MAX_LENGTH + 10);
    expect(
      buildAuditLogData(ENTRY, fakeRequest({ headers: { 'user-agent': long } })).userAgent,
    ).toBe('U'.repeat(512));
    expect(buildAuditLogData(ENTRY, fakeRequest({ headers: {} })).userAgent).toBeNull();
  });

  it('redacts before and after', () => {
    const data = buildAuditLogData(
      { ...ENTRY, before: { passwordHash: 'h1' }, after: { passwordHash: 'h2', fullName: 'An' } },
      null,
    );
    expect(data.before).toEqual({ passwordHash: REDACTED });
    expect(data.after).toEqual({ passwordHash: REDACTED, fullName: 'An' });
    expect(JSON.stringify(data)).not.toMatch(/h1|h2/);
  });
});
