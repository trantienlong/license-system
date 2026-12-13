import type { DashboardSummary } from '@license-system/shared';
import type { ScopeUser } from '../../common/scope/customer-scope.service';
import { DASHBOARD_CACHE_TTL_MS, DashboardCache, dashboardCacheKey } from './dashboard-cache';

/* Cache của Dashboard (Story 6.2 TCCN 5): khóa theo vai trò, hạn đo bằng `CLOCK`. */

const STAFF_A: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000a', role: 'STAFF' };
const STAFF_B: ScopeUser = { id: '6f1c0000-0000-4000-8000-00000000000b', role: 'STAFF' };
const ADMIN: ScopeUser = { id: '6f1c0000-0000-4000-8000-0000000000ad', role: 'ADMIN' };
const START = new Date('2026-12-10T03:00:00.000Z').getTime();

function summary(revenueToday: number): DashboardSummary {
  return {
    cards: {
      totalCustomers: 0,
      active: 0,
      trial: 0,
      expiringSoon: 0,
      expired: 0,
      pendingPayment: 0,
      online: 0,
      revenueToday,
      revenueMonth: 0,
      revenuePrevMonth: 0,
      revenueMonthChange: null,
      ordersMonth: 0,
    },
    revenueDays: [{ period: '2026-12-10', value: revenueToday }],
    revenueMonths: [],
    newCustomerMonths: [],
    loginDays: [],
    planShare: [{ planId: null, planName: null, revenue: revenueToday }],
  };
}

function setup() {
  let now = START;
  const cache = new DashboardCache({ now: () => new Date(now) });
  return {
    cache,
    /** Đặt đồng hồ ở `START + ms`. */
    at: (ms: number) => {
      now = START + ms;
    },
  };
}

describe('dashboardCacheKey', () => {
  it('keys ADMIN by the staff filter', () => {
    expect(dashboardCacheKey(ADMIN)).toBe('ADMIN:all');
    expect(dashboardCacheKey(ADMIN, STAFF_A.id)).toBe(`ADMIN:${STAFF_A.id}`);
  });

  it('keys STAFF by their own id, ignoring staffId', () => {
    expect(dashboardCacheKey(STAFF_A)).toBe(`STAFF:${STAFF_A.id}`);
    expect(dashboardCacheKey(STAFF_A, STAFF_B.id)).toBe(`STAFF:${STAFF_A.id}`);
    expect(dashboardCacheKey(STAFF_B)).toBe(`STAFF:${STAFF_B.id}`);
    expect(dashboardCacheKey(STAFF_A)).not.toBe(dashboardCacheKey(STAFF_B));
  });

  it('fails closed: any role other than ADMIN is keyed as STAFF', () => {
    const other = { id: STAFF_A.id, role: 'OWNER' } as unknown as ScopeUser;
    expect(dashboardCacheKey(other, STAFF_B.id)).toBe(`STAFF:${STAFF_A.id}`);
  });
});

describe('DashboardCache', () => {
  it('hits until 59 999 ms after set and misses from 60 000 ms (CLOCK)', () => {
    const { cache, at } = setup();
    const value = summary(500_000);
    expect(cache.get('STAFF:a')).toBeUndefined();
    cache.set('STAFF:a', value);

    at(DASHBOARD_CACHE_TTL_MS - 1);
    expect(cache.get('STAFF:a')).toBe(value);
    expect(DASHBOARD_CACHE_TTL_MS).toBe(60_000);
    at(DASHBOARD_CACHE_TTL_MS);
    expect(cache.get('STAFF:a')).toBeUndefined();
  });

  it('keeps one value per key', () => {
    const { cache } = setup();
    cache.set('STAFF:a', summary(1));
    cache.set('STAFF:b', summary(2));
    expect(cache.get('STAFF:a')?.cards.revenueToday).toBe(1);
    expect(cache.get('STAFF:b')?.cards.revenueToday).toBe(2);
    expect(cache.get('ADMIN:all')).toBeUndefined();
  });

  it('drops the expired entries on set', () => {
    const { cache, at } = setup();
    cache.set('ADMIN:one', summary(1));
    cache.set('ADMIN:two', summary(2));
    at(30_000);
    cache.set('ADMIN:three', summary(3));
    expect(cache.size).toBe(3);

    at(60_000);
    cache.set('ADMIN:four', summary(4));
    expect(cache.size).toBe(2);
    expect(cache.get('ADMIN:three')?.cards.revenueToday).toBe(3);
    expect(cache.get('ADMIN:four')?.cards.revenueToday).toBe(4);
  });

  it('restarts the window when a key is set again', () => {
    const { cache, at } = setup();
    cache.set('STAFF:a', summary(1));
    at(59_000);
    cache.set('STAFF:a', summary(2));
    at(100_000);
    expect(cache.get('STAFF:a')?.cards.revenueToday).toBe(2);
  });

  it('freezes the stored value, deeply', () => {
    const { cache } = setup();
    const value = summary(1);
    cache.set('STAFF:a', value);
    const stored = cache.get('STAFF:a')!;
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored.cards)).toBe(true);
    expect(Object.isFrozen(stored.revenueDays)).toBe(true);
    expect(Object.isFrozen(stored.revenueDays[0])).toBe(true);
    expect(Object.isFrozen(stored.planShare[0])).toBe(true);
    expect(() => {
      (stored.cards as { revenueToday: number }).revenueToday = 9;
    }).toThrow(TypeError);
  });
});
