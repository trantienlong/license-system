import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fingerprintOf } from '../src/crypto.ts';
import { base64UrlDecode } from '../src/encoding.ts';
import { LicenseClient } from '../src/license-client.ts';
import { MemoryStore } from '../src/store.ts';
import type { LicenseEnvelope, LicenseState } from '../src/types.ts';
import { FakeClock } from './support/fake-clock.ts';
import { API_URL, FakeServer, type Reply } from './support/fake-server.ts';
import { storeState } from './support/harness.ts';

/**
 * Chạy `client-sdk/test-vectors/gate-vectors.json` (TCCN 5–10) qua `LicenseClient` + `MemoryStore`
 * + `FakeClock`. Ngữ nghĩa từng trường: xem `note` trong file vector.
 */

interface VectorStore {
  sessionToken: string | null;
  envelope: LicenseEnvelope | null;
  lastServerTime: string | null;
}

type VectorResponse =
  | { kind: 'networkError' }
  | { kind: 'timeout' }
  | { kind: 'none' }
  | { kind: 'http'; status: number; body: unknown };

interface VectorStep {
  action: 'gate' | 'retry';
  now: string;
  monotonicMs: number;
  nonce: string | null;
  response: VectorResponse;
  expect: Partial<LicenseState>;
  expectStore: VectorStore;
}

interface GateVectors {
  version: number;
  note: string;
  publicKeys: Record<string, string>;
  appSalt: string;
  rawId: string;
  fingerprint: string;
  appVersion: string;
  cases: { name: string; criterion: string; store: VectorStore; steps: VectorStep[] }[];
}

const VECTOR_FILE = new URL('../../test-vectors/gate-vectors.json', import.meta.url);
const raw = readFileSync(VECTOR_FILE, 'utf8');
const vectors = JSON.parse(raw) as GateVectors;

const OFFLINE_RETRY = [{ delay: 60_000, remaining: 60_000 }];

function toReply(response: VectorResponse): Reply | null {
  switch (response.kind) {
    case 'none':
      return null;
    case 'http':
      return { kind: 'http', status: response.status, body: response.body };
    default:
      return response;
  }
}

/** Mọi tên khóa (ở mọi độ sâu) của một giá trị JSON. */
function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((item) => allKeys(item, keys));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      keys.add(key);
      allKeys(item, keys);
    }
  }
  return keys;
}

describe('gate-vectors.json', () => {
  it('định dạng: version 1, đủ TCCN 5–10, dấu vân tay = sha256(appSalt + rawId)', () => {
    expect(vectors.version).toBe(1);
    expect(new Set(vectors.cases.map((c) => c.criterion))).toEqual(
      new Set(['TCCN 5', 'TCCN 6', 'TCCN 7', 'TCCN 8', 'TCCN 9', 'TCCN 10']),
    );
    expect(new Set(vectors.cases.map((c) => c.name)).size).toBe(vectors.cases.length);
    expect(fingerprintOf(vectors.appSalt, vectors.rawId)).toBe(vectors.fingerprint);
    expect(Object.keys(vectors.publicKeys)).toEqual(['k1', 'k2']);
  });

  it('không chứa khóa bí mật', () => {
    const keys = allKeys(vectors);
    for (const forbidden of ['privateKey', 'secretKey', 'seed', 'private', 'secret', 'd']) {
      expect(keys.has(forbidden)).toBe(false);
    }
    expect(raw).not.toMatch(/PRIVATE KEY/);
  });
});

describe.each(vectors.cases)('$criterion · $name', ({ store: initial, steps }) => {
  it('mọi trạng thái phát ra và store sau mỗi bước khớp vector', async () => {
    const [first] = steps;
    if (first === undefined) {
      throw new Error('Ca không có bước nào');
    }
    const clock = new FakeClock({ wall: Date.parse(first.now), mono: first.monotonicMs });
    const server = new FakeServer({ now: clock.now });
    const store = new MemoryStore({
      sessionToken: initial.sessionToken,
      envelope: initial.envelope === null ? null : JSON.stringify(initial.envelope),
      lastServerTime: initial.lastServerTime,
    });
    const nonces: Uint8Array[] = [];
    const client = new LicenseClient({
      apiUrl: API_URL,
      publicKeys: vectors.publicKeys,
      store,
      machineId: () => vectors.rawId,
      appSalt: vectors.appSalt,
      appVersion: vectors.appVersion,
      deviceName: 'Vector runner',
      os: 'test',
      fetch: server.fetch,
      now: clock.now,
      monotonicNow: clock.monotonicNow,
      timers: clock.timers,
      randomBytes: (length) => {
        const next = nonces.shift();
        if (next === undefined || next.length !== length) {
          throw new Error('Không có nonce cho request này');
        }
        return next;
      },
    });
    const states: LicenseState[] = [];
    client.onStateChange((state) => states.push(state));

    for (const [index, step] of steps.entries()) {
      const label = `bước ${index} (${step.action} ${step.now})`;
      states.length = 0;
      const requestsBefore = server.requests.length;
      if (step.nonce !== null) {
        const bytes = base64UrlDecode(step.nonce);
        expect(bytes, label).not.toBeNull();
        nonces.push(bytes ?? new Uint8Array());
      }
      const reply = toReply(step.response);
      if (reply !== null) {
        server.reply(reply);
      }

      if (step.action === 'gate') {
        clock.setWall(Date.parse(step.now));
        clock.setMono(step.monotonicMs);
        const returned = await client.gate();
        expect(returned, label).toMatchObject(step.expect);
      } else {
        expect(clock.pending(), label).toEqual(OFFLINE_RETRY);
        await clock.advance(60_000);
        expect(clock.now(), label).toBe(Date.parse(step.now));
        expect(clock.monotonicNow(), label).toBe(step.monotonicMs);
      }

      expect(states, label).toHaveLength(1);
      expect(states[0], label).toMatchObject(step.expect);
      const newRequests = server.requests.slice(requestsBefore);
      if (step.nonce === null) {
        expect(newRequests, label).toHaveLength(0);
      } else {
        expect(newRequests, label).toHaveLength(1);
        expect(newRequests[0], label).toMatchObject({
          method: 'POST',
          path: '/license/check',
          body: { nonce: step.nonce },
          headers: { 'x-device-fingerprint': vectors.fingerprint },
        });
      }
      expect(server.queued, label).toBe(0);
      expect(await storeState(store), label).toEqual(step.expectStore);
      const offlineOpen = states[0]?.type === 'open' && states[0].offline;
      expect(clock.pending(), label).toEqual(offlineOpen ? OFFLINE_RETRY : []);
    }
    expect(server.unexpected).toBe(0);
    client.stopHeartbeat();
  });
});
