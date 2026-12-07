import type { PrismaService } from '../../prisma/prisma.service';
import type { Clock } from '../time/clock';
import { ADMIN_USER_CACHE_TTL_MS, AdminUserCache, type CachedAdminUser } from './admin-user.cache';

const ID = '6f1c0000-0000-4000-8000-000000000001';

function user(overrides: Partial<CachedAdminUser> = {}): CachedAdminUser {
  return {
    id: ID,
    username: 'an',
    fullName: 'Nguyễn An',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    deletedAt: null,
    ...overrides,
  };
}

function setup() {
  let now = Date.parse('2026-12-05T00:00:00Z');
  const clock: Clock = { now: () => new Date(now) };
  const findUnique = jest.fn();
  const prisma = { adminUser: { findUnique } } as unknown as PrismaService;
  const cache = new AdminUserCache(prisma, clock);
  return {
    cache,
    findUnique,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('AdminUserCache', () => {
  it('loads the user once and serves it from memory for less than 30 seconds', async () => {
    const { cache, findUnique, advance } = setup();
    findUnique.mockResolvedValueOnce(user());

    await expect(cache.get(ID)).resolves.toEqual(user());
    advance(ADMIN_USER_CACHE_TTL_MS - 1);
    findUnique.mockResolvedValueOnce(user({ isActive: false }));
    await expect(cache.get(ID)).resolves.toEqual(user());

    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: ID },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        mustChangePassword: true,
        isActive: true,
        deletedAt: true,
      },
    });
  });

  it('reloads from the DB once 30 seconds have passed on the clock', async () => {
    const { cache, findUnique, advance } = setup();
    findUnique.mockResolvedValueOnce(user()).mockResolvedValueOnce(user({ isActive: false }));

    await cache.get(ID);
    advance(ADMIN_USER_CACHE_TTL_MS);

    await expect(cache.get(ID)).resolves.toEqual(user({ isActive: false }));
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('reloads right away after invalidate', async () => {
    const { cache, findUnique } = setup();
    findUnique.mockResolvedValueOnce(user()).mockResolvedValueOnce(user({ role: 'ADMIN' }));

    await cache.get(ID);
    cache.invalidate(ID);

    await expect(cache.get(ID)).resolves.toEqual(user({ role: 'ADMIN' }));
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('returns null for an unknown id without caching the miss', async () => {
    const { cache, findUnique } = setup();
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(user());

    await expect(cache.get(ID)).resolves.toBeNull();
    await expect(cache.get(ID)).resolves.toEqual(user());
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});
