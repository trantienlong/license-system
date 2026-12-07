import { createHmac } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../config/env';
import type { Clock } from '../time/clock';
import { AccessTokenService } from './access-token.service';

const SECRET = 'unit-test-jwt-access-secret-0123456789';
const USER_ID = '6f1c0000-0000-4000-8000-000000000001';
const START = Date.parse('2026-12-05T00:00:00Z');

function setup(secret = SECRET) {
  let now = START;
  const clock: Clock = { now: () => new Date(now) };
  const jwt = new JwtService({ secret, verifyOptions: { algorithms: ['HS256'] } });
  const env = { JWT_ACCESS_TTL: 900 } as Env;
  return {
    service: new AccessTokenService(jwt, clock, env),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function decode(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

describe('AccessTokenService', () => {
  it('signs HS256 with iat from the clock, exp = iat + TTL and only sub as claim', () => {
    const { service } = setup();
    const token = service.sign(USER_ID);

    expect(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    expect(decode(token)).toEqual({ sub: USER_ID, iat: START / 1000, exp: START / 1000 + 900 });
    expect(service.verify(token)).toEqual(decode(token));
  });

  it('rejects the token once the clock reaches exp', () => {
    const { service, advance } = setup();
    const token = service.sign(USER_ID);

    advance(899_999);
    expect(service.verify(token)).not.toBeNull();
    advance(1);
    expect(service.verify(token)).toBeNull();
  });

  it('rejects a token signed with another secret, alg none, garbage and a non-UUID sub', () => {
    const { service } = setup();
    const other = setup('another-secret-of-at-least-32-characters').service.sign(USER_ID);
    const header = b64url({ alg: 'none', typ: 'JWT' });
    const payload = b64url({ sub: USER_ID, iat: START / 1000, exp: START / 1000 + 900 });

    expect(service.verify(other)).toBeNull();
    expect(service.verify(`${header}.${payload}.`)).toBeNull();
    expect(service.verify('not-a-jwt')).toBeNull();

    const hs256 = b64url({ alg: 'HS256', typ: 'JWT' });
    const badSub = b64url({ sub: 'admin', iat: START / 1000, exp: START / 1000 + 900 });
    const signature = createHmac('sha256', SECRET).update(`${hs256}.${badSub}`).digest('base64url');
    expect(service.verify(`${hs256}.${badSub}.${signature}`)).toBeNull();
  });
});
