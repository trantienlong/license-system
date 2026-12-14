import { clientAddress, clientIp } from './client-ip';

describe('clientIp', () => {
  it('prefers the address from X-Forwarded-For (req.ips[0]) over req.ip', () => {
    expect(clientIp({ ips: ['203.0.113.1'], ip: '10.0.0.1' })).toBe('203.0.113.1');
  });

  it('falls back to req.ip, then to "unknown"', () => {
    expect(clientIp({ ips: [], ip: '10.0.0.1' })).toBe('10.0.0.1');
    expect(clientIp({ ips: [], ip: undefined })).toBe('unknown');
  });

  it('normalizes like ThrottlerGuard: IPv4-mapped IPv6 to IPv4, IPv6 to its /64 subnet', () => {
    expect(clientIp({ ips: [], ip: '::ffff:127.0.0.1' })).toBe('127.0.0.1');
    const a = clientIp({ ips: ['2001:db8:1:2::a'], ip: undefined });
    const b = clientIp({ ips: ['2001:db8:1:2::b'], ip: undefined });
    expect(a).toBe(b);
    expect(clientIp({ ips: ['2001:db8:1:3::a'], ip: undefined })).not.toBe(a);
  });
});

describe('clientAddress (Story 7.2)', () => {
  it('keeps the full IPv6 address and maps IPv4-mapped IPv6 to IPv4', () => {
    expect(clientAddress({ ips: ['2001:db8:1:2::a'], ip: undefined })).toBe('2001:db8:1:2::a');
    expect(clientAddress({ ips: [], ip: '::ffff:127.0.0.1' })).toBe('127.0.0.1');
    expect(clientAddress({ ips: ['203.0.113.1'], ip: '10.0.0.1' })).toBe('203.0.113.1');
    expect(clientAddress({ ips: [], ip: undefined })).toBe('unknown');
  });
});
